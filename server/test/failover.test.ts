import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it, mock } from 'node:test';
import { createApp } from '../src/app.ts';
import { DB_KEY, LEASE_KEY, MANIFEST_KEY, Leader, Replica, restore, type FailoverStore, type Lease } from '../src/failover.ts';
import { S3Backend } from '../src/s3.ts';
import { startFakeS3, type FakeS3 } from './fakeS3.ts';

// A spare server ready to take over: one lease at a time, the copies it restores from.

let fake: FakeS3;
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'slash-failover-'));
  dirs.push(d);
  return d;
};
let prefixN = 0;
/** A fresh corner of the bucket for each test. */
const bucket = () => new S3Backend({ endpoint: fake.url, region: 'auto', bucket: 'fo', accessKeyId: 'AKFO', secretAccessKey: 'sekret', prefix: `t${++prefixN}/` });

before(async () => {
  fake = await startFakeS3({ bucket: 'fo', region: 'auto', keys: { AKFO: 'sekret' } });
});
after(async () => {
  await fake.close();
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('the failover lease', () => {
  it('goes to one server; the other takes it only once it is stale, and the first then stops', async () => {
    const store = bucket();
    let clock = 1_000_000;
    const lost: (Lease | undefined)[] = [];
    const a = new Leader({ node: 'pl1', store, now: () => clock, onLost: (h) => lost.push(h) });
    const b = new Leader({ node: 'de1', store, now: () => clock, onLost: () => assert.fail('b lost') });
    assert.deepEqual(await a.acquire(), { ok: true, term: 1 });
    // the spare cannot start while the main one renews
    clock += 60_000;
    await a.renew();
    clock += 60_000;
    const refused = await b.acquire();
    assert.equal(refused.ok, false);
    assert.equal(!refused.ok && refused.holder?.node, 'pl1');
    // the main one stops renewing (down): after 90 s the spare takes it, in a new term
    clock += 91_000;
    assert.deepEqual(await b.acquire(), { ok: true, term: 2 });
    // the old one, back, finds it gone at its next renewal and stops
    await a.renew();
    assert.equal(lost.length, 1);
    assert.equal(lost[0]?.node, 'de1');
    assert.equal(a.holding, false);
    // and restarted, it does not start while the new one holds it
    const again = new Leader({ node: 'pl1', store, now: () => clock, onLost: () => {} });
    assert.equal((await again.acquire()).ok, false);
    // a restart of the holder keeps its term
    const bAgain = new Leader({ node: 'de1', store, now: () => clock, onLost: () => {} });
    assert.deepEqual(await bAgain.acquire(), { ok: true, term: 2 });
  });

  it('two servers racing for a free lease: only one gets it', async () => {
    const store = bucket();
    const results = await Promise.all(['x1', 'x2', 'x3'].map((node) => new Leader({ node, store, onLost: () => {} }).acquire()));
    assert.equal(results.filter((r) => r.ok).length, 1);
    const lease = JSON.parse((await store.readTagged(LEASE_KEY))!.data.toString('utf8')) as Lease;
    assert.equal(lease.term, 1);
  });

  it('a bucket out of reach does not stop the main server', async () => {
    const store = bucket();
    const a = new Leader({ node: 'pl1', store, onLost: () => assert.fail('lost'), log: () => {} });
    await a.acquire();
    fake.failNext(2);
    await a.renew();
    assert.equal(a.holding, true);
    await a.renew();
    assert.equal(a.holding, true);
  });
});

describe('an old database does not come back over a newer one', () => {
  /** One server: its folder and database (a note of what it has), started and stopped like index.ts does. */
  function machine(node: string, store: FailoverStore, now: () => number) {
    const dir = tmp();
    const dbFile = path.join(dir, 'social.db');
    const start = async () => {
      const leader = new Leader({ node, store, dbFile, now, onLost: () => {} });
      const got = await leader.acquire();
      if (!got.ok) return { got };
      const db = new DatabaseSync(dbFile);
      db.exec('CREATE TABLE IF NOT EXISTS notes (x TEXT)');
      const replica = new Replica({ node, store, db, dbFile, dataDir: dir, leader, now });
      return {
        got,
        write: (x: string) => db.prepare('INSERT INTO notes VALUES (?)').run(x),
        notes: () => (db.prepare('SELECT x FROM notes').all() as { x: string }[]).map((r) => r.x),
        copy: () => replica.copyDb(true),
        stop: () => db.close(),
      };
    };
    return { dbFile, start, restore: () => restore({ store, dbFile, dataDir: dir, now }) };
  }

  it('refuses to start over the copy of the server that took over, until it is restored', async () => {
    const store = bucket();
    let clock = Date.parse('2026-10-01T08:00:00Z');
    const pl1 = machine('pl1', store, () => clock);
    const de1 = machine('de1', store, () => clock);
    // the first start ever, with an empty bucket
    let main = await pl1.start();
    assert.deepEqual(main.got, { ok: true, term: 1 });
    main.write!('stare');
    await main.copy!();
    main.stop!();
    // a normal restart, however long after
    clock += 5 * 86400_000;
    main = await pl1.start();
    assert.deepEqual(main.got, { ok: true, term: 1 });
    await main.copy!();
    main.stop!();

    // the spare never given the database does not start with its empty one; after promote.sh's restore it does
    clock += 91_000;
    assert.equal((await de1.start()).got.ok, false);
    await de1.restore();
    let spare = await de1.start();
    assert.deepEqual(spare.got, { ok: true, term: 2 });
    spare.write!('nowe');
    await spare.copy!();
    spare.stop!();

    // days later both are down and the old main one comes up first: refused, the lease and the copy untouched
    clock += 5 * 86400_000;
    const refused = (await pl1.start()).got as { ok: false; newer?: { node: string; term: number } };
    assert.equal(refused.ok, false);
    assert.equal(refused.newer?.node, 'de1');
    assert.equal(refused.newer?.term, 2);
    assert.equal((JSON.parse((await store.readTagged(LEASE_KEY))!.data.toString('utf8')) as Lease).node, 'de1');
    // the spare itself may come back
    spare = await de1.start();
    assert.deepEqual(spare.got, { ok: true, term: 2 });
    spare.stop!();

    // the way back (README): restored here, it starts with everything, and the spare is now the old one
    clock += 91_000;
    await pl1.restore();
    main = await pl1.start();
    assert.deepEqual(main.got, { ok: true, term: 3 });
    assert.deepEqual(main.notes!(), ['stare', 'nowe']);
    await main.copy!();
    main.stop!();
    clock += 91_000;
    assert.equal((await de1.start()).got.ok, false);

    // the lease file lost: the count goes on, so the spare's old database still does not pass for a new one
    await store.delete(LEASE_KEY);
    assert.equal((await de1.start()).got.ok, false);
    main = await pl1.start();
    assert.deepEqual(main.got, { ok: true, term: 4 });
    main.stop!();
  });

  it('does not lock out the current main server updated without its term file, even before its first copy', async () => {
    const store = bucket();
    let clock = Date.parse('2026-10-01T08:00:00Z');
    const pl1 = machine('pl1', store, () => clock);
    const de1 = machine('de1', store, () => clock);
    const main = await pl1.start();
    await main.copy!();
    main.stop!();
    clock += 91_000;
    await de1.restore();
    (await de1.start()).stop!();
    // de1 holds the lease, the last copy is still pl1's, and its older version kept no term
    await fs.rm(`${de1.dbFile}.term`);
    clock += 86400_000;
    const again = await de1.start();
    assert.deepEqual(again.got, { ok: true, term: 2 });
    // and once it has sent its own copy too
    await again.copy!();
    again.stop!();
    await fs.rm(`${de1.dbFile}.term`);
    const third = await de1.start();
    assert.equal(third.got.ok, true);
    third.stop!();
  });

  it('a bucket that cannot be read fails the start, as before', async () => {
    const store = bucket();
    const pl1 = machine('pl1', store, Date.now);
    const broken: FailoverStore = Object.assign(Object.create(store) as FailoverStore, {
      readTagged: async (key: string) => {
        if (key !== LEASE_KEY) throw new Error('S3 500');
        return store.readTagged(key);
      },
    });
    await assert.rejects(new Leader({ node: 'pl1', store: broken, dbFile: pl1.dbFile, onLost: () => {} }).acquire(), /S3 500/);
    assert.equal(await store.readTagged(LEASE_KEY), undefined);
  });
});

describe('the copies the spare restores from', () => {
  it('one file or delete that fails does not hold up the rest, and the manifest is saved', async () => {
    const store = bucket();
    const dir = tmp();
    const dbFile = path.join(dir, 'social.db');
    const db = new DatabaseSync(dbFile);
    const leader = new Leader({ node: 'pl1', store, onLost: () => {} });
    await leader.acquire();
    let bad = '';
    const picky: FailoverStore = Object.assign(Object.create(store) as FailoverStore, {
      put: async (key: string, data: Buffer, type?: string) => {
        if (key === bad) throw new Error('za duży');
        return store.put(key, data, type);
      },
      delete: async (key: string) => {
        if (key === bad) throw new Error('nie da się');
        return store.delete(key);
      },
    });
    const replica = new Replica({ node: 'pl1', store: picky, db, dbFile, dataDir: dir, leader });
    const manifest = async () => Object.keys(JSON.parse((await store.readTagged(MANIFEST_KEY))!.data.toString('utf8'))).sort();
    for (const f of ['a', 'b', 'c']) await fs.writeFile(path.join(dir, f), f);
    bad = 'files/a';
    await assert.rejects(replica.copyFiles(), /1 .*za duży/);
    assert.deepEqual(await manifest(), ['b', 'c']);
    // the next round sends what is left; a manifest that did not go out is sent then too
    bad = MANIFEST_KEY;
    await assert.rejects(replica.copyFiles(), /za duży/);
    bad = '';
    await replica.copyFiles();
    assert.deepEqual(await manifest(), ['a', 'b', 'c']);
    // the same with deleting
    await fs.rm(path.join(dir, 'a'));
    await fs.rm(path.join(dir, 'b'));
    bad = 'files/a';
    await assert.rejects(replica.copyFiles(), /nie da się/);
    assert.deepEqual(await manifest(), ['a', 'c']);
    db.close();
  });

  it('files the copy does not have are put aside, never sent back, and go after 30 days', async () => {
    const store = bucket();
    const dir = tmp();
    const dbFile = path.join(dir, 'social.db');
    const db = new DatabaseSync(dbFile);
    db.exec('CREATE TABLE t (x)');
    const leader = new Leader({ node: 'pl1', store, onLost: () => {} });
    await leader.acquire();
    await fs.writeFile(path.join(dir, 'zostaje'), 'x');
    const main = new Replica({ node: 'pl1', store, db, dbFile, dataDir: dir, leader });
    await main.copyDb(true);
    await main.copyFiles();
    db.close();

    const spare = tmp();
    const spareDb = path.join(spare, 'social.db');
    await fs.mkdir(path.join(spare, 'logs'));
    await fs.writeFile(path.join(spare, 'logs', 'usuniety'), 'dawno skasowany na głównym');
    const stamp = Date.parse('2026-10-01T08:00:00Z');
    await restore({ store, dbFile: spareDb, dataDir: spare, now: () => stamp });
    const aside = path.join(spare, `.before-restore-${stamp}`);
    assert.equal(await fs.readFile(path.join(aside, 'logs', 'usuniety'), 'utf8'), 'dawno skasowany na głównym');
    await assert.rejects(fs.access(path.join(spare, 'logs', 'usuniety')));

    const db2 = new DatabaseSync(spareDb);
    let clock = stamp + 29 * 86400_000;
    const replica = new Replica({ node: 'de1', store, db: db2, dbFile: spareDb, dataDir: spare, leader, now: () => clock });
    assert.deepEqual(await replica.copyFiles(), { sent: 0, removed: 0 });
    await replica.copyDb(true);
    await fs.access(aside);
    clock += 2 * 86400_000;
    await replica.copyDb(true);
    await assert.rejects(fs.access(aside));
    db2.close();
  });

  it('copies the database and the files, and the spare puts them back in place', async () => {
    const store = bucket();
    const mainDir = tmp();
    const dbFile = path.join(mainDir, 'social.db');
    const app = createApp({ dbFile, publicUrl: 'http://localhost', allowDevLogin: true, loginsPerMinute: 1000, oauth: {} });
    await new Promise<void>((r) => app.server.listen(0, r));
    const base = `http://127.0.0.1:${(app.server.address() as import('node:net').AddressInfo).port}`;
    try {
      const leader = new Leader({ node: 'pl1', store, onLost: () => {} });
      await leader.acquire();
      let clock = Date.parse('2026-10-29T08:00:00Z');
      const replica = new Replica({ node: 'pl1', store, db: app.db.sql, dbFile, dataDir: mainDir, leader, now: () => clock });
      await fetch(base + '/v1/auth/dev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zapasowy' }) });
      assert.equal(await replica.copyDb(), true);
      // nothing changed: no copy
      clock += 30_000;
      assert.equal(await replica.copyDb(), false);
      assert.ok(fake.objects.has(`t${prefixN}/${DB_KEY}`));
      assert.ok(fake.objects.has(`t${prefixN}/db/hourly/2026-10-29T08.db.gz`));
      assert.ok(fake.objects.has(`t${prefixN}/db/daily/2026-10-29.db.gz`));

      await fs.mkdir(path.join(mainDir, 'logs', 'ab'), { recursive: true });
      await fs.writeFile(path.join(mainDir, 'logs', 'ab', 'log1.gz'), 'pierwszy');
      await fs.writeFile(path.join(mainDir, 'gone.txt'), 'zniknie');
      assert.deepEqual(await replica.copyFiles(), { sent: 2, removed: 0 });
      // unchanged: nothing sent; one changed, one removed
      assert.deepEqual(await replica.copyFiles(), { sent: 0, removed: 0 });
      await fs.writeFile(path.join(mainDir, 'logs', 'ab', 'log1.gz'), 'drugi, dłuższy');
      await fs.rm(path.join(mainDir, 'gone.txt'));
      assert.deepEqual(await replica.copyFiles(), { sent: 1, removed: 1 });
      // a folder that cannot be read for a moment (too many open files): the round stops, its copies stay
      const readdir = mock.method(fs, 'readdir', async () => {
        throw Object.assign(new Error('EMFILE: too many open files'), { code: 'EMFILE' });
      });
      try {
        await assert.rejects(replica.copyFiles(), /EMFILE/);
      } finally {
        readdir.mock.restore();
      }
      assert.ok([...fake.objects.keys()].some((k) => k.endsWith('logs/ab/log1.gz')));
      assert.deepEqual(await replica.copyFiles(), { sent: 0, removed: 0 });
      // stopping: the last copy of the database goes out even with nothing changed, and the files from the last minute
      await fs.writeFile(path.join(mainDir, 'ostatni.txt'), 'tuż przed zatrzymaniem');
      assert.equal(await replica.final(), true);
      assert.ok([...fake.objects.keys()].some((k) => k.endsWith('ostatni.txt')));
      await fs.rm(path.join(mainDir, 'ostatni.txt'));
      assert.deepEqual(await replica.copyFiles(), { sent: 0, removed: 1 });

      // the spare: an old database of its own is kept aside, the copy put in its place
      const spareDir = tmp();
      const spareDb = path.join(spareDir, 'social.db');
      await fs.writeFile(spareDb, 'stara baza');
      const done = await restore({ store, dbFile: spareDb, dataDir: spareDir, now: () => 42 });
      assert.equal(done.files, 1);
      assert.equal(await fs.readFile(path.join(spareDir, 'logs', 'ab', 'log1.gz'), 'utf8'), 'drugi, dłuższy');
      assert.equal(await fs.readFile(path.join(spareDir, 'social.db.before-restore-42'), 'utf8'), 'stara baza');
      await assert.rejects(fs.access(path.join(spareDir, 'gone.txt')));
      const restored = new DatabaseSync(spareDb);
      const user = restored.prepare("SELECT name FROM users WHERE name = 'Zapasowy'").get() as { name: string } | undefined;
      restored.close();
      assert.equal(user?.name, 'Zapasowy');
      // the same again: nothing more to fetch
      assert.equal((await restore({ store, dbFile: spareDb, dataDir: spareDir })).files, 0);
    } finally {
      await app.close();
    }
  });

  it('a server without the lease copies nothing (the new main server copies)', async () => {
    const store = bucket();
    const dir = tmp();
    const db = new DatabaseSync(path.join(dir, 'social.db'));
    db.exec('CREATE TABLE t (x)');
    const leader = new Leader({ node: 'pl1', store, onLost: () => {} });
    const replica = new Replica({ node: 'pl1', store, db, dbFile: path.join(dir, 'social.db'), dataDir: dir, leader });
    assert.equal(await replica.copyDb(true), false);
    assert.deepEqual(await replica.copyFiles(), { sent: 0, removed: 0 });
    db.close();
  });

  it('hourly copies older than 48 hours and daily ones older than 30 days go', async () => {
    const store = bucket();
    const dir = tmp();
    const dbFile = path.join(dir, 'social.db');
    const db = new DatabaseSync(dbFile);
    db.exec('CREATE TABLE t (x)');
    await store.put('db/hourly/2026-10-26T08.db.gz', Buffer.from('x'));
    await store.put('db/hourly/2026-10-28T09.db.gz', Buffer.from('x'));
    await store.put('db/daily/2026-09-01.db.gz', Buffer.from('x'));
    await store.put('db/daily/2026-10-20.db.gz', Buffer.from('x'));
    const leader = new Leader({ node: 'pl1', store, onLost: () => {} });
    await leader.acquire();
    const replica = new Replica({ node: 'pl1', store, db, dbFile, dataDir: dir, leader, now: () => Date.parse('2026-10-29T08:30:00Z') });
    await replica.copyDb(true);
    const keys = (await store.list('db/')).map((o) => o.key).sort();
    assert.deepEqual(keys, ['db/daily/2026-10-20.db.gz', 'db/daily/2026-10-29.db.gz', 'db/hourly/2026-10-28T09.db.gz', 'db/hourly/2026-10-29T08.db.gz', 'db/latest.db.gz', 'db/latest.json']);
    db.close();
  });
});
