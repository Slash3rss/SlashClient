import { backup, type DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzip as gzipCb } from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { S3Backend } from './s3.ts';
import type { ListedObject } from './storage.ts';

/**
 * A spare server, ready to take over when the main one goes down (deploy/failover/README.md).
 *
 * Only one server at a time takes in players' changes: the one holding the lease, a small file in
 * the bucket (R2) it renews every 15 s and writes only if nobody changed it since it read it. A
 * server that finds the lease taken by another does not start, and one that loses it while running
 * stops at once: after a takeover the old one, coming back, cannot write over what the new one did.
 *
 * The one holding it copies its database to the bucket every 30 s (when something changed), with
 * hourly and daily copies kept as backups, and the files next to the database (shared profiles,
 * clips on the server's disk, logs, chat pictures) as they change. The spare, taking over, restores
 * both from there (failoverRestore.ts) and starts.
 */

/** Packing the database off the main thread: the copy every 30 s must not hold up players' requests. */
const gzip = promisify(gzipCb);

/** What failover asks of the bucket (S3Backend; the tests' fake S3 answers the same). */
export interface FailoverStore {
  readTagged(key: string): Promise<{ data: Buffer; etag: string } | undefined>;
  putIf(key: string, data: Buffer, etag: string | null): Promise<string | undefined>;
  put(key: string, data: Buffer, type?: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<ListedObject[]>;
}

export interface Lease {
  node: string;
  /** Goes up by one each time another server takes the lease over. */
  term: number;
  renewedAt: number;
}

export const LEASE_KEY = 'leader.json';
export const DB_KEY = 'db/latest.db.gz';
export const DB_META_KEY = 'db/latest.json';
export const FILES_PREFIX = 'files/';
export const MANIFEST_KEY = 'files-manifest.json';
/** A lease not renewed for this long is free: the server holding it is down (or cut off). */
export const LEASE_TTL_MS = 90_000;

const json = (v: unknown) => Buffer.from(JSON.stringify(v));

/**
 * The term the database here is from, kept next to it: written with every copy sent and after a restore.
 * A server that was down through a takeover finds the bucket's copy newer than this, and must not start.
 */
const termFile = (dbFile: string) => `${dbFile}.term`;
async function knownTerm(dbFile: string | undefined): Promise<number> {
  // none yet (a first start, or a database from before this file was kept): 0
  return Number(dbFile && (await fs.readFile(termFile(dbFile), 'utf8').catch(() => ''))) || 0;
}

interface DbMeta { node: string; term: number; at: number }

export interface LeaderOptions {
  node: string;
  store: FailoverStore;
  /** The database this server would serve: checked against the bucket's copy before the lease is taken. */
  dbFile?: string;
  ttlMs?: number;
  renewMs?: number;
  now?: () => number;
  /** The lease went to another server: this one must stop taking changes at once. */
  onLost: (holder: Lease | undefined) => void;
  log?: (message: string) => void;
}

export class Leader {
  term = 0;
  holding = false;
  private etag: string | null = null;
  private timer?: NodeJS.Timeout;
  private readonly now: () => number;
  private readonly ttl: number;

  private readonly o: LeaderOptions;

  constructor(o: LeaderOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
    this.ttl = o.ttlMs ?? LEASE_TTL_MS;
  }

  async read(): Promise<{ lease?: Lease; etag: string | null }> {
    const got = await this.o.store.readTagged(LEASE_KEY);
    if (!got) return { etag: null };
    try {
      return { lease: JSON.parse(got.data.toString('utf8')) as Lease, etag: got.etag };
    } catch {
      // a broken file is taken over like a free lease
      return { etag: got.etag };
    }
  }

  /**
   * Another server's copy newer than the database here: starting would serve old data and write it over the
   * new one. Not asked when the lease was last this server's: nobody else has run since.
   */
  private async newerCopy(known: number): Promise<DbMeta | undefined> {
    const got = await this.o.store.readTagged(DB_META_KEY);
    if (!got) return undefined;
    let meta: DbMeta;
    try {
      meta = JSON.parse(got.data.toString('utf8')) as DbMeta;
    } catch {
      return undefined;
    }
    return meta.node !== this.o.node && meta.term > known ? meta : undefined;
  }

  /**
   * Takes the lease when it is free, stale or this server's already; says who holds it otherwise, or whose
   * newer copy (`newer`) must be restored first.
   */
  async acquire(): Promise<{ ok: true; term: number } | { ok: false; holder?: Lease; newer?: DbMeta }> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { lease, etag } = await this.read();
      const now = this.now();
      if (lease && lease.node !== this.o.node && now - lease.renewedAt < this.ttl) return { ok: false, holder: lease };
      const known = await knownTerm(this.o.dbFile);
      if (this.o.dbFile && lease?.node !== this.o.node) {
        const newer = await this.newerCopy(known);
        if (newer) return { ok: false, newer };
      }
      // with the lease file gone the count goes on from the database's term, or an old copy would look new enough
      const next: Lease = { node: this.o.node, term: !lease ? known + 1 : lease.node === this.o.node ? lease.term : lease.term + 1, renewedAt: now };
      const tag = await this.o.store.putIf(LEASE_KEY, json(next), etag);
      if (tag !== undefined) {
        this.term = next.term;
        this.etag = tag;
        this.holding = true;
        return { ok: true, term: next.term };
      }
      // another server wrote in between: read again and judge anew
    }
    return { ok: false, holder: (await this.read()).lease };
  }

  /** Renews the lease every 15 s while this server runs. */
  start() {
    this.timer = setInterval(() => void this.renew(), this.o.renewMs ?? 15_000);
    this.timer.unref?.();
  }

  stop() {
    clearInterval(this.timer);
  }

  async renew(): Promise<void> {
    if (!this.holding) return;
    const next: Lease = { node: this.o.node, term: this.term, renewedAt: this.now() };
    try {
      let tag = await this.o.store.putIf(LEASE_KEY, json(next), this.etag);
      if (tag === undefined) {
        const { lease, etag } = await this.read();
        if (!lease || lease.node !== this.o.node || lease.term !== this.term) return this.lose(lease);
        // still ours (its tag read anew): renewed on the second go
        tag = await this.o.store.putIf(LEASE_KEY, json(next), etag);
        if (tag === undefined) return;
      }
      this.etag = tag;
    } catch (err) {
      // the bucket out of reach: this server goes on serving (the spare only takes over when it cannot reach this one either)
      this.o.log?.(`awaryjność: nie udało się odnowić dzierżawy: ${(err as Error).message}`);
    }
  }

  private lose(holder: Lease | undefined) {
    this.holding = false;
    this.stop();
    this.o.onLost(holder);
  }
}

/** Files next to the database that are the database itself (copied as a whole, not as files), and its term. */
const SKIP = /(\.db|\.db-wal|\.db-shm|\.db-journal|\.term|\.snapshot|\.tmp|\.before-restore-\d+)$/;
/** A folder of files put aside by a restore. */
const ASIDE = /^\.before-restore-(\d+)$/;
/** The privacy policy promises no copy older than this. */
const KEEP_COPIES_MS = 30 * 86400_000;
/**
 * A round of file copies stops after this many failures in a row: the bucket is out of reach, and the database's
 * copies wait for the round to end. shortcut: that many files next to each other that never go through hold up
 * those after them (said in the log each minute); try the failed ones last if it ever happens.
 */
const FAILURES_IN_A_ROW = 10;

async function walk(dir: string, base = dir, out: Map<string, { size: number; mtimeMs: number }> = new Map()) {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    // a folder gone is gone; one that could not be read (too many open files) must not look emptied,
    // or its copies in the bucket would be removed: the round stops and the next one tries again
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return out;
    throw err;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && ASIDE.test(e.name)) continue;
    if (e.isDirectory()) await walk(full, base, out);
    else if (e.isFile() && !SKIP.test(e.name)) {
      const st = await fs.stat(full).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return undefined;
        throw err;
      });
      if (st) out.set(path.relative(base, full).split(path.sep).join('/'), { size: st.size, mtimeMs: Math.round(st.mtimeMs) });
    }
  }
  return out;
}

type Manifest = Record<string, [size: number, mtimeMs: number]>;

export interface ReplicaOptions {
  node: string;
  store: FailoverStore;
  db: DatabaseSync;
  dbFile: string;
  /** The folder whose files are copied (the database's own folder). */
  dataDir: string;
  leader: Leader;
  now?: () => number;
  log?: (message: string) => void;
}

export class Replica {
  private changes = -1;
  private lastDb = 0;
  private manifest?: Manifest;
  /** Changes the bucket's manifest does not have yet. */
  private manifestDirty = false;
  private timers: NodeJS.Timeout[] = [];
  private busy = false;
  /** The copy going on, so the last one when stopping waits for it (both use the same snapshot file). */
  private running: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;

  private readonly o: ReplicaOptions;

  constructor(o: ReplicaOptions) {
    this.o = o;
    this.now = o.now ?? Date.now;
  }

  start() {
    const every = (ms: number, fn: () => Promise<unknown>) => {
      const t = setInterval(() => void this.once(fn), ms);
      t.unref?.();
      this.timers.push(t);
    };
    every(30_000, () => this.copyDb());
    every(60_000, () => this.copyFiles());
    void this.once(async () => {
      await this.copyDb(true);
      await this.copyFiles();
    });
  }

  stop() {
    for (const t of this.timers) clearInterval(t);
  }

  /** One copy at a time (a big first copy of the files may outlast the next tick). */
  private async once(fn: () => Promise<unknown>) {
    if (this.busy) return;
    this.busy = true;
    this.running = (async () => {
      try {
        await fn();
      } catch (err) {
        this.o.log?.(`awaryjność: kopia do magazynu nie wyszła: ${(err as Error).message}`);
      } finally {
        this.busy = false;
      }
    })();
    await this.running;
  }

  /**
   * Stopping (a deploy, a planned switch): the copy going on finishes, then a last one of the database and of the files
   * from the last minute, never two at once. The database first: the time to stop is short.
   */
  async final(): Promise<boolean> {
    this.stop();
    await this.running;
    this.busy = true;
    try {
      const copied = await this.copyDb(true);
      await this.copyFiles();
      return copied;
    } finally {
      this.busy = false;
    }
  }

  /**
   * The database to the bucket, when anything changed since the last copy (or 10 minutes passed),
   * plus an hourly and a daily copy kept 48 hours and 30 days. Only while holding the lease.
   */
  async copyDb(force = false): Promise<boolean> {
    if (!this.o.leader.holding) return false;
    const changes = Number((this.o.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
    const now = this.now();
    if (!force && changes === this.changes && now - this.lastDb < 10 * 60_000) return false;
    const tmp = `${this.o.dbFile}.snapshot`;
    await backup(this.o.db, tmp);
    let data: Buffer;
    try {
      data = await gzip(await fs.readFile(tmp));
    } finally {
      await fs.rm(tmp, { force: true });
    }
    // lost in the meantime: the new holder's copy is the one that counts
    if (!this.o.leader.holding) return false;
    await this.o.store.put(DB_KEY, data, 'application/gzip');
    await this.o.store.put(DB_META_KEY, json({ node: this.o.node, term: this.o.leader.term, at: now, bytes: data.length }), 'application/json');
    const iso = new Date(now).toISOString();
    const hour = `db/hourly/${iso.slice(0, 13)}.db.gz`;
    const day = `db/daily/${iso.slice(0, 10)}.db.gz`;
    if (new Date(this.lastDb).toISOString().slice(0, 13) !== iso.slice(0, 13) || force) await this.o.store.put(hour, data, 'application/gzip');
    if (new Date(this.lastDb).toISOString().slice(0, 10) !== iso.slice(0, 10) || force) {
      await this.o.store.put(day, data, 'application/gzip');
      await this.prune(now);
    }
    this.changes = changes;
    this.lastDb = now;
    await fs.writeFile(termFile(this.o.dbFile), String(this.o.leader.term));
    return true;
  }

  /** Hourly copies older than 48 hours and daily ones older than 30 days go, and so do files a restore put aside. */
  private async prune(now: number) {
    for (const [prefix, keepMs] of [['db/hourly/', 48 * 3600_000], ['db/daily/', KEEP_COPIES_MS]] as const) {
      for (const o of await this.o.store.list(prefix)) {
        // "2026-10-29T08" or "2026-10-29"
        const name = o.key.slice(prefix.length).replace('.db.gz', '');
        const when = Date.parse(name.length === 13 ? `${name}:00:00Z` : `${name}T00:00:00Z`);
        if (Number.isFinite(when) && now - when > keepMs) await this.o.store.delete(o.key);
      }
    }
    for (const name of await fs.readdir(this.o.dataDir)) {
      const aside = ASIDE.exec(name);
      if (!aside || now - Number(aside[1]) <= KEEP_COPIES_MS) continue;
      await fs.rm(path.join(this.o.dataDir, name), { recursive: true, force: true })
        .catch((err: Error) => this.o.log?.(`awaryjność: nie udało się usunąć starego ${name}: ${err.message}`));
    }
  }

  /**
   * The files next to the database: new and changed ones sent, removed ones removed. One that fails does not
   * hold up the rest: what went out is noted in the manifest, then the round ends with the failure.
   */
  async copyFiles(): Promise<{ sent: number; removed: number }> {
    if (!this.o.leader.holding) return { sent: 0, removed: 0 };
    if (!this.manifest) {
      const got = await this.o.store.readTagged(MANIFEST_KEY);
      this.manifest = got ? (JSON.parse(got.data.toString('utf8')) as Manifest) : {};
    }
    const local = await walk(this.o.dataDir);
    const manifest = this.manifest;
    let sent = 0;
    let removed = 0;
    let failed = 0;
    let inRow = 0;
    let first: Error | undefined;
    /** Does one change; false when it failed (tried again in the next round). */
    const attempt = async (change: () => Promise<void>) => {
      if (inRow >= FAILURES_IN_A_ROW) return false;
      try {
        await change();
        inRow = 0;
        this.manifestDirty = true;
        return true;
      } catch (err) {
        first ??= err as Error;
        failed++;
        inRow++;
        return false;
      }
    };
    for (const [rel, st] of local) {
      const known = manifest[rel];
      if (known && known[0] === st.size && known[1] === st.mtimeMs) continue;
      if (inRow >= FAILURES_IN_A_ROW) break;
      const data = await fs.readFile(path.join(this.o.dataDir, rel)).catch(() => undefined);
      if (!data || !this.o.leader.holding) continue;
      if (!(await attempt(() => this.o.store.put(FILES_PREFIX + rel, data)))) continue;
      manifest[rel] = [st.size, st.mtimeMs];
      sent++;
    }
    for (const rel of Object.keys(manifest)) {
      if (local.has(rel) || !this.o.leader.holding) continue;
      if (!(await attempt(() => this.o.store.delete(FILES_PREFIX + rel)))) continue;
      delete manifest[rel];
      removed++;
    }
    if (this.manifestDirty && this.o.leader.holding) {
      await this.o.store.put(MANIFEST_KEY, json(manifest), 'application/json');
      this.manifestDirty = false;
    }
    if (first) throw new Error(`pliki, które nie wyszły: ${failed} (pierwszy błąd: ${first.message})`, { cause: first });
    return { sent, removed };
  }
}

/**
 * The spare taking over: the last copy of the database and the files from the bucket put in place.
 * A database already there is kept aside (`.before-restore-<time>`), never deleted, and so are files the
 * copy does not have (in a folder of that name): left in place, they would go back to the bucket.
 */
export async function restore(o: { store: FailoverStore; dbFile: string; dataDir: string; log?: (m: string) => void; now?: () => number }): Promise<{ dbAt?: number; files: number }> {
  const log = o.log ?? (() => {});
  const stamp = (o.now ?? Date.now)();
  await fs.mkdir(o.dataDir, { recursive: true });
  const db = await o.store.readTagged(DB_KEY);
  const meta = await o.store.readTagged(DB_META_KEY);
  const { at: dbAt, term } = meta ? (JSON.parse(meta.data.toString('utf8')) as DbMeta) : {} as Partial<DbMeta>;
  if (db) {
    await fs.rm(termFile(o.dbFile), { force: true });
    for (const suffix of ['', '-wal', '-shm']) {
      const file = o.dbFile + suffix;
      await fs.rename(file, `${file}.before-restore-${stamp}`).catch(() => undefined);
    }
    await fs.writeFile(o.dbFile, gunzipSync(db.data));
    log(`baza z ${dbAt ? new Date(dbAt).toISOString() : '?'} odtworzona`);
  } else log('w magazynie nie ma kopii bazy');
  const got = await o.store.readTagged(MANIFEST_KEY);
  const manifest = got ? (JSON.parse(got.data.toString('utf8')) as Manifest) : {};
  // without a manifest nothing is known about the files: they stay
  let aside = 0;
  for (const rel of got ? (await walk(o.dataDir)).keys() : []) {
    if (Object.hasOwn(manifest, rel)) continue;
    const to = path.join(o.dataDir, `.before-restore-${stamp}`, rel);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(path.join(o.dataDir, rel), to);
    aside++;
  }
  if (aside) log(`pliki, których nie ma w kopii: ${aside} odłożonych do .before-restore-${stamp}`);
  let files = 0;
  for (const [rel, [size, mtimeMs]] of Object.entries(manifest)) {
    // nothing outside the data folder, whatever the manifest says
    const target = path.resolve(o.dataDir, rel);
    if (!target.startsWith(path.resolve(o.dataDir) + path.sep)) continue;
    const st = await fs.stat(target).catch(() => undefined);
    if (st && st.size === size && Math.round(st.mtimeMs) === mtimeMs) continue;
    const obj = await o.store.readTagged(FILES_PREFIX + rel);
    if (!obj) continue;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, obj.data);
    // the same time as on the main server, so the main one's next copy does not send it all again after a failback
    await fs.utimes(target, new Date(mtimeMs), new Date(mtimeMs)).catch(() => undefined);
    files++;
  }
  log(`pliki: ${files} pobranych`);
  // last: a restore broken off halfway must be run again before the server starts
  if (db && term) await fs.writeFile(termFile(o.dbFile), String(term));
  return { dbAt, files };
}

/** The bucket and the node's name from the environment (FAILOVER_*); undefined: failover is off. */
export function failoverFromEnv(env = process.env): { node: string; store: S3Backend } | undefined {
  const node = env.FAILOVER_NODE?.trim();
  if (!node || !env.FAILOVER_S3_ENDPOINT || !env.FAILOVER_S3_BUCKET || !env.FAILOVER_S3_KEY_ID || !env.FAILOVER_S3_SECRET) return undefined;
  return {
    node,
    store: new S3Backend({
      endpoint: env.FAILOVER_S3_ENDPOINT,
      region: env.FAILOVER_S3_REGION || 'auto',
      bucket: env.FAILOVER_S3_BUCKET,
      accessKeyId: env.FAILOVER_S3_KEY_ID,
      secretAccessKey: env.FAILOVER_S3_SECRET,
      prefix: env.FAILOVER_S3_PREFIX ?? 'slashclient-failover/',
    }),
  };
}
