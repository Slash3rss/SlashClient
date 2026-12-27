import AdmZip from 'adm-zip';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, openAsBlob } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { netFetch, sha1File } from './download';
import { FOLDERS, installMrpack, modIdOf, packSnapshot, readPackSnapshot, writePackSnapshot, type ManifestEntry } from './modrinth';
import { applySettings, CONFIG_ITEMS, includePath, manualFilesOf, OPTION_FILES, packedPaths, readPackSummary, settingsOf, uniqueName, type PackPart } from './profilePack';
import { inGame } from './sharedPacks';
import { shareErrorText } from './profileShare';
import { brokenName, newProfile, type Profile } from './store';
import { APP_VERSION } from '../shared/version';
import { t } from '../shared/i18n';

/**
 * Profiles kept on the player's SlashClient account (server: profileCloud.ts), so the same
 * profile works on a second computer. A profile is uploaded as the same .mrpack a share code
 * uses (mods as links, configs and the HUD layout inside, the launcher's settings of the
 * profile), without worlds. Which local profile is which cloud profile, and the revision each
 * last saw, is kept in cloud-profiles.json in the launcher's folder (never in the game folder,
 * so copying a profile does not copy the link).
 */

/** What goes to the account: everything but the worlds. */
export const CLOUD_PARTS: PackPart[] = ['mods', 'resourcepacks', 'shaderpacks', 'config', 'options', 'servers', 'settings'];
/**
 * The most a download may take: the highest limit the admin panel ever allowed. Not the limit of the moment,
 * so a profile saved before the limit was lowered can still be downloaded.
 */
const DOWNLOAD_MAX_BYTES = 2048 * 1024 * 1024;

export interface CloudProfile {
  id: string;
  name: string;
  gameVersion: string;
  loader: string;
  device: string;
  size: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface CloudLimits { maxBytes: number; maxProfiles: number; quotaBytes: number; used: number }

/** A local profile's link to its copy on the account. */
export interface CloudLink {
  cloudId: string;
  /** The revision last uploaded from or downloaded to this computer. */
  revision: number;
  /** When that happened: files changed later count as local changes. */
  syncedAt: number;
  /** The profile's launcher settings at that moment (a hash), so changing e.g. the memory counts too. */
  settingsHash: string;
  /** Upload by itself after each game session. */
  auto: boolean;
  /** The SlashClient account the copy is on; links made by older launchers do not say. */
  owner?: string;
}

/**
 * What to do with a profile:
 * - upload: only this computer changed it (or the account has no copy)
 * - download: only the account's copy is newer
 * - conflict: both changed since the last sync, the player picks which one wins
 * - none: both are the same
 */
export type CloudAction = 'upload' | 'download' | 'conflict' | 'none';

export function cloudAction(link: CloudLink | undefined, remote: CloudProfile | undefined, localChanged: boolean): CloudAction {
  if (!link || !remote) return 'upload';
  // the account went back (its copy was deleted and uploaded again elsewhere): this one is at least as good
  if (remote.revision < link.revision) return localChanged ? 'conflict' : 'download';
  if (remote.revision === link.revision) return localChanged ? 'upload' : 'none';
  return localChanged ? 'conflict' : 'download';
}

export const settingsHash = (profile: Profile) => createHash('sha1')
  .update(JSON.stringify({ ...settingsOf(profile), ...(profile.cloudSkip?.length ? { cloudSkip: profile.cloudSkip } : {}) })).digest('hex');

// ---------- what the copy leaves alone ----------

const CONTENT_DIRS = ['mods', 'resourcepacks', 'shaderpacks', ...CONFIG_ITEMS];
const SINGLE_FILES = [...OPTION_FILES, 'servers.dat'];

/** The list as it may be kept: it comes from the page or from a pack, and only names things a copy carries. */
export function cleanSkip(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ok = (rel: unknown): rel is string => typeof rel === 'string' && rel.length <= 300 && !rel.includes('\\')
    && !rel.split('/').includes('..') && (SINGLE_FILES.includes(rel) || CONTENT_DIRS.includes(rel.split('/')[0]));
  return [...new Set(raw.filter(ok))].slice(0, 2000).sort();
}

/** Whether a path is on the list, by itself or through a folder it is in; a mod switched off is still the same mod. */
export function isSkipped(rel: string, skip: Set<string>): boolean {
  const parts = rel.replace(/\\/g, '/').replace(/\.disabled$/, '').split('/');
  return parts.some((_, i) => skip.has(parts.slice(0, i + 1).join('/')));
}

/** The list after an update: a file on it that was replaced by its project's new file hands its place over (a pack kept next to the new one: both). */
export function skipAfterUpdate(skip: string[], before: ManifestEntry[], after: ManifestEntry[]): string[] {
  const rel = (m: ManifestEntry) => `${FOLDERS[m.type]}/${m.filename}`;
  const now = new Set(after.map(rel)), known = new Set(before.map(rel));
  return cleanSkip(skip.flatMap((s) => {
    const old = before.find((m) => rel(m) === s);
    const next = old && after.find((m) => m.type === old.type && m.projectId === old.projectId && m.source === old.source && !known.has(rel(m)));
    return next ? [...(now.has(s) ? [s] : []), rel(next)] : [s];
  }));
}

/** Removes a folder of the profile, all but what the copy leaves alone. */
async function removeUnskipped(gameDir: string, rel: string, skip: Set<string>): Promise<void> {
  if (isSkipped(rel, skip)) return;
  const full = path.join(gameDir, rel);
  if (![...skip].some((s) => s.startsWith(`${rel}/`))) return fs.rm(full, { recursive: true, force: true });
  for (const name of await fs.readdir(full).catch(() => [] as string[])) await removeUnskipped(gameDir, `${rel}/${name}`, skip);
}

/** One thing the player can leave out; `missing`: on the list, but not on this computer. */
export interface CloudFile { rel: string; bytes: number; missing?: boolean }

/** What a copy of the profile is made of, with sizes on the disk, for the window with the choice. */
export async function cloudFiles(gameDir: string, skip: string[]): Promise<CloudFile[]> {
  const sizeOf = async (rel: string): Promise<number> => {
    const full = inGame(gameDir, rel);
    const stat = await fs.stat(full).catch(() => undefined);
    if (!stat?.isDirectory()) return stat?.size ?? 0;
    let sum = 0;
    for (const name of await fs.readdir(full).catch(() => [] as string[])) if (!name.startsWith('.')) sum += await sizeOf(`${rel}/${name}`);
    return sum;
  };
  const rels: string[] = [];
  for (const dir of CONTENT_DIRS) {
    for (const name of await fs.readdir(inGame(gameDir, dir)).catch(() => [] as string[])) {
      if (!name.startsWith('.') && !name.endsWith('.disabled')) rels.push(`${dir}/${name}`);
    }
  }
  for (const file of SINGLE_FILES) if (existsSync(path.join(gameDir, file))) rels.push(file);
  const files: CloudFile[] = await Promise.all(rels.map(async (rel) => ({ rel, bytes: await sizeOf(rel) })));
  // a whole folder on the list is the group's own switch, not a file that is gone
  const gone = skip.filter((s) => !rels.includes(s) && !CONTENT_DIRS.includes(s));
  return [...files, ...gone.map((rel) => ({ rel, bytes: 0, missing: true }))];
}

/** The newest modification time among the files a cloud copy carries (0 when there are none). */
export async function newestChange(gameDir: string, skip: string[] = []): Promise<number> {
  const left = new Set(skip);
  let newest = 0;
  let seen = 0;
  const walk = async (rel: string, depth: number) => {
    if (seen > 20_000 || depth > 12 || isSkipped(rel, left)) return;
    const full = inGame(gameDir, rel);
    const stat = await fs.stat(full).catch(() => undefined);
    if (!stat) return;
    seen++;
    if (stat.isFile()) {
      newest = Math.max(newest, stat.mtimeMs);
      return;
    }
    if (!stat.isDirectory()) return;
    // a deleted file changes its folder's time
    newest = Math.max(newest, stat.mtimeMs);
    for (const name of await fs.readdir(full).catch(() => [] as string[])) {
      if (name.startsWith('.')) continue;
      await walk(path.join(rel, name), depth + 1);
    }
  };
  for (const rel of ['mods', 'resourcepacks', 'shaderpacks', ...CONFIG_ITEMS, ...OPTION_FILES, 'servers.dat']) await walk(rel, 0);
  return newest;
}

/** Whether the profile changed on this computer since its last sync. */
export async function changedSince(gameDir: string, profile: Profile, link: CloudLink): Promise<boolean> {
  if (settingsHash(profile) !== link.settingsHash) return true;
  // a second of slack: some file systems keep times coarser than the clock
  return (await newestChange(gameDir, profile.cloudSkip)) > link.syncedAt + 1000;
}

// ---------- the links, on disk ----------

export class CloudLinks {
  private links: Record<string, CloudLink> = {};
  private loaded?: Promise<void>;
  /** Writes go one after another, each through its own temporary file. */
  private saving: Promise<void> = Promise.resolve();
  private saves = 0;
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  private load(): Promise<void> {
    this.loaded ??= fs.readFile(this.file, 'utf8').then(async (text) => {
      let raw: Record<string, CloudLink>;
      try {
        raw = JSON.parse(text) as Record<string, CloudLink>;
      } catch {
        // never started over on top of a file that is there: the next save would drop every link in it
        await fs.rename(this.file, brokenName(this.file)).catch(() => {});
        return;
      }
      for (const [id, l] of Object.entries(raw ?? {})) {
        if (l && typeof l.cloudId === 'string' && typeof l.revision === 'number') this.links[id] = { ...l, auto: !!l.auto, syncedAt: Number(l.syncedAt) || 0, settingsHash: String(l.settingsHash ?? '') };
      }
    }, (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return;
      // unreadable for now (locked by an antivirus): tried again next time instead of saving over it
      this.loaded = undefined;
      throw err;
    });
    return this.loaded;
  }

  /**
   * Each SlashClient account used on this computer has a link of its own to a profile: the first one's is under the
   * profile's id (as older launchers read it), another's under "id@account". One without an owner is anybody's.
   */
  private key(profileId: string, owner?: string): string {
    const own = `${profileId}@${owner}`;
    const first = this.links[profileId];
    return owner && (this.links[own] || (first?.owner && first.owner !== owner)) ? own : profileId;
  }

  async get(profileId: string, owner?: string): Promise<CloudLink | undefined> {
    await this.load();
    return this.links[this.key(profileId, owner)];
  }

  /** The links of this account, by profile. */
  async all(owner?: string): Promise<Record<string, CloudLink>> {
    await this.load();
    const ids = new Set(Object.keys(this.links).map((key) => key.split('@')[0]));
    return Object.fromEntries([...ids].flatMap((id) => {
      const link = this.links[this.key(id, owner)];
      return link ? [[id, link]] : [];
    }));
  }

  async set(profileId: string, link: CloudLink | undefined, owner = link?.owner): Promise<void> {
    await this.load();
    const key = this.key(profileId, owner);
    if (link) this.links[key] = link;
    else delete this.links[key];
    const json = JSON.stringify(this.links, null, 2);
    const write = async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.${++this.saves}.tmp`;
      await fs.writeFile(tmp, json);
      await fs.rename(tmp, this.file).catch(async (err) => {
        await fs.rm(tmp, { force: true }).catch(() => {});
        throw err;
      });
    };
    const next = this.saving.then(write, write);
    this.saving = next.catch(() => {});
    return next;
  }
}

// ---------- talking to the server ----------

/** The server's error codes in words (the share codes' texts for the rest). */
export function cloudErrorText(code: string | undefined, status: number): string {
  const texts: Record<string, string> = {
    unauthorized: t('Zaloguj się do SlashClient (zakładka Znajomi), żeby zapisywać profile na koncie.'),
    too_large: t('Profil jest za duży, żeby zapisać go na koncie.'),
    cloud_limit: t('Na koncie jest już najwięcej profili, ile można trzymać. Usuń któryś i spróbuj ponownie.'),
    cloud_quota: t('Profile na koncie zajmują już cały limit miejsca. Usuń któryś i spróbuj ponownie.'),
    cloud_conflict: t('Kopia na koncie zmieniła się na innym komputerze.'),
    not_found: t('Tego profilu nie ma już na koncie.'),
    storage_full: t('Serwerowi SlashClient skończyło się miejsce na pliki. Spróbuj później.'),
    storage_unavailable: t('Miejsce na pliki na serwerze SlashClient jest chwilowo niedostępne. Spróbuj za chwilę.'),
  };
  return (code && texts[code]) || shareErrorText(code, status);
}

/** An error with the server's code, so the page can tell a conflict from other failures. */
export class CloudError extends Error {
  readonly code: string | undefined;
  constructor(code: string | undefined, status: number, message = cloudErrorText(code, status)) {
    super(message);
    this.code = code;
  }
}

const base = (server: string) => server.replace(/\/$/, '');
const headers = (token: string) => ({ 'X-SlashClient': `launcher/${APP_VERSION}`, Authorization: `Bearer ${token}` });

async function failed(res: Response): Promise<never> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new CloudError(body.error ?? (res.status === 413 ? 'too_large' : undefined), res.status);
}

export async function listCloud(server: string, token: string): Promise<{ profiles: CloudProfile[]; limits?: CloudLimits }> {
  const res = await netFetch(`${base(server)}/v1/cloud-profiles`, { headers: headers(token), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) await failed(res);
  return (await res.json()) as { profiles: CloudProfile[]; limits?: CloudLimits };
}

/** The account's copy, or undefined when it has none. */
export async function cloudInfo(server: string, token: string, id: string): Promise<CloudProfile | undefined> {
  const res = await netFetch(`${base(server)}/v1/cloud-profiles/${id}`, { headers: headers(token), signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) return undefined;
  if (!res.ok) await failed(res);
  return ((await res.json()) as { profile: CloudProfile }).profile;
}

/** The SlashClient account a session belongs to. */
async function accountId(server: string, token: string): Promise<string> {
  const res = await netFetch(`${base(server)}/v1/me`, { headers: headers(token), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) await failed(res);
  const { id } = (await res.json()) as { id?: unknown };
  if (typeof id !== 'string' || !id) throw new CloudError(undefined, res.status);
  return id;
}

const mb = (bytes: number) => Math.max(0.1, Math.round((bytes / 1024 / 1024) * 10) / 10);

/** What takes the most room in a pack, largest first: whole mods and packs, and each mod's settings ("resourcepacks/My pack"). */
export function biggestInPack(file: string, count = 3): { name: string; bytes: number }[] {
  const sizes = new Map<string, number>();
  for (const entry of new AdmZip(file).getEntries()) {
    const [top, ...rest] = entry.entryName.split('/');
    if (top !== 'overrides' || !rest.length) continue;
    const name = rest.slice(0, 2).join('/');
    sizes.set(name, (sizes.get(name) ?? 0) + entry.header.compressedSize);
  }
  return [...sizes].map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes).slice(0, count);
}

/** Why the pack does not fit and what to take out of the profile. `limit`: the server's, when it is what stopped the pack. */
function tooLarge(file: string, size: number, limit?: number): CloudError {
  const why = limit
    ? t('Profil jest za duży, żeby zapisać go na koncie: ma {0} MB, a limit to {1} MB.', mb(size), mb(limit))
    : t('Profil jest za duży, żeby zapisać go na koncie.');
  const biggest = biggestInPack(file).map((f) => `${f.name} (${mb(f.bytes)} MB)`).join(', ');
  return new CloudError('too_large', 413, biggest ? `${why} ${t('Najwięcej zajmują: {0}. Możesz je pominąć: „Co pomijać” w ustawieniach profilu, w „Profil na koncie”.', biggest)}` : why);
}

export async function uploadCloud(opts: {
  server: string; token: string; id: string; file: string; name: string; gameVersion: string; loader: string; base: number; force?: boolean;
}): Promise<CloudProfile> {
  // asked each time: the limit is set in the admin panel. Checked here so a too big pack is not sent at all;
  // when the answer does not come, the server decides about the upload itself
  const limit = await listCloud(opts.server, opts.token).then((r) => r.limits?.maxBytes, () => undefined);
  const { size } = await fs.stat(opts.file);
  if (limit && size > limit) throw tooLarge(opts.file, size, limit);
  const query = new URLSearchParams({
    name: opts.name, game: opts.gameVersion, loader: opts.loader, device: os.hostname().slice(0, 60), base: String(opts.base), ...(opts.force ? { force: '1' } : {}),
  });
  const res = await netFetch(`${base(opts.server)}/v1/cloud-profiles/${opts.id}?${query}`, {
    method: 'PUT',
    headers: { ...headers(opts.token), 'Content-Type': 'application/x-modrinth-modpack+zip' },
    // read from the disk as it goes, not held in memory
    body: await openAsBlob(opts.file),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (res.status === 413) throw tooLarge(opts.file, size);
  if (!res.ok) await failed(res);
  return ((await res.json()) as { profile: CloudProfile }).profile;
}

/** Downloads the account's copy into `dest`; answers its revision. */
export async function downloadCloud(server: string, token: string, id: string, dest: string): Promise<number> {
  const res = await netFetch(`${base(server)}/v1/cloud-profiles/${id}/file`, { headers: headers(token), signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) await failed(res);
  if (Number(res.headers.get('content-length')) > DOWNLOAD_MAX_BYTES) throw new CloudError('too_large', 413);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > DOWNLOAD_MAX_BYTES) throw new CloudError('too_large', 413);
    chunks.push(chunk);
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, Buffer.concat(chunks));
  return Number(res.headers.get('x-cloud-revision')) || 0;
}

export async function deleteCloud(server: string, token: string, id: string): Promise<void> {
  const res = await netFetch(`${base(server)}/v1/cloud-profiles/${id}`, { method: 'DELETE', headers: headers(token), signal: AbortSignal.timeout(15_000) });
  if (!res.ok && res.status !== 404) await failed(res);
}

export const newCloudId = () => randomUUID();
export const validCloudId = (raw: unknown): raw is string => typeof raw === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(raw);

// ---------- installing the account's copy ----------

/** The modpack's own mods in the profile: mod id → its place on the modpack's list. One the player swapped for their own file is not the pack's. */
async function packModIds(gameDir: string): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const [i, entry] of (await readPackSnapshot(gameDir)).entries()) {
    const rel = typeof entry === 'string' ? entry : entry.path;
    if (!/^mods[\\/][^\\/]+\.jar$/i.test(rel)) continue;
    const file = ['', '.disabled'].map((end) => path.join(gameDir, rel + end)).find((f) => existsSync(f));
    if (!file || (typeof entry !== 'string' && await sha1File(file) !== entry.sha1)) continue;
    const id = await modIdOf(file);
    if (id) ids.set(id, i);
  }
  return ids;
}

/** The modpack's mods the other computer has in another version: the list follows them, or the pack's next version would add a second file next to each. */
async function followPackMods(gameDir: string, ids: Map<string, number>): Promise<void> {
  if (!ids.size) return;
  const list = await readPackSnapshot(gameDir);
  for (const name of await fs.readdir(path.join(gameDir, 'mods')).catch(() => [] as string[])) {
    if (!/\.jar(\.disabled)?$/i.test(name)) continue;
    const file = path.join(gameDir, 'mods', name);
    const at = ids.get((await modIdOf(file)) ?? '');
    if (at === undefined) continue;
    const rel = `mods/${name.replace(/\.disabled$/i, '')}`;
    list[at] = typeof list[at] === 'string' ? path.normalize(rel) : { path: rel, sha1: await sha1File(file) };
  }
  await writePackSnapshot(gameDir, list);
}

/**
 * Makes the profile what the pack says: mods and configs are replaced as a whole (a file deleted
 * on the other computer goes here too; all of them are in the snapshot taken before), resource packs,
 * shaders and game settings are written over, and the launcher's settings of the profile follow.
 * What the copy leaves alone (chosen here, or on the computer that sent it) stays as it is.
 */
export async function installInto(profile: Profile, gameDir: string, file: string, onStage?: Stage): Promise<void> {
  const summary = readPackSummary(file);
  if (summary.kind !== 'mrpack') throw new Error(t('To nie jest modpack Modrinth (.mrpack).'));
  const sent = summary.settings?.cloudSkip;
  const skip = new Set([...(profile.cloudSkip ?? []), ...cleanSkip(sent)]);
  const packMods = await packModIds(gameDir);
  for (const rel of ['mods', ...CONFIG_ITEMS]) await removeUnskipped(gameDir, rel, skip);
  // the list of what was installed from where: rebuilt by the next update check
  await fs.rm(path.join(gameDir, '.slashclient', 'content.json'), { force: true });
  // installMrpack lists everything it placed as the modpack's own files, and a modpack update deletes
  // those: the player's own mods must not end up on that list, so the profile's list stays as it was
  const packFiles = await fs.readFile(packSnapshot(gameDir), 'utf8').catch(() => undefined);
  const info = await installMrpack(file, gameDir, onStage, (rel) => includePath(CLOUD_PARTS)(rel) && !isSkipped(rel, skip));
  if (packFiles === undefined) await fs.rm(packSnapshot(gameDir), { force: true });
  else {
    await fs.writeFile(packSnapshot(gameDir), packFiles);
    await followPackMods(gameDir, packMods);
  }
  Object.assign(profile, { versionId: info.gameVersion, loader: info.loader, loaderVersion: info.loaderVersion });
  if (summary.settings) {
    applySettings(profile, summary.settings, true);
    if (profile.icon === 'custom') profile.iconVersion = Date.now();
  }
  // a copy from an older launcher says nothing about it: the choice made here stays
  if (sent) {
    // what stayed here because of this computer's own list, and the copy does not have (the other one's file of the mod
    // may be another version): still left out, or the next copy would carry it there next to that version
    const packed = packedPaths(file);
    const own = (profile.cloudSkip ?? []).filter((s) => ['', '.disabled'].some((end) => existsSync(path.join(gameDir, s + end))) && !packed.some((p) => p === s || p.startsWith(`${s}/`)));
    profile.cloudSkip = cleanSkip([...cleanSkip(sent), ...own]);
  }
  if (!summary.settings?.name) profile.name = summary.name.slice(0, 40);
  // a custom icon whose picture was not in the pack falls back to the default one
  if (profile.icon === 'custom' && !['png', 'webp', 'gif'].some((ext) => existsSync(path.join(gameDir, '.slashclient', `icon.${ext}`)))) profile.icon = '';
  const manual = manualFilesOf(summary.settings);
  profile.manualFiles = manual.length ? manual : undefined;
}

// ---------- the launcher's side (IPC) ----------

type Handle = <T extends unknown[], R>(channel: string, fn: (...args: T) => Promise<R> | R) => void;
type Stage = (stage: string, done: number, total: number) => void;
/** `action` 'cloud': the card offers to pick the version (opens the profile's account card). */
interface Task { progress: Stage; finish: (ok: boolean, message: string, profileId?: string, missing?: number, action?: 'cloud') => void }

export interface CloudDeps {
  /** A new profile is being filled from the account, or no longer: a launcher update waits for it. */
  making?: (on: boolean) => void;
  handle: Handle;
  profiles: () => Profile[];
  gameDir: (profile: Profile) => string;
  /** Whether this profile's game runs now (its files are in use and change). */
  running: (profileId: string) => boolean;
  persist: () => Promise<void>;
  startTask: (title: string) => Task;
  /** The SlashClient server and the signed-in session; throws when nobody is signed in. */
  session: () => { server: string; token: string };
  signedIn: () => boolean;
  /** Writes the profile as a .mrpack with these parts (the same as export and share codes). */
  pack: (profile: Profile, out: string, parts: PackPart[], onStage: Stage) => Promise<{ gameVersion: string }>;
  /** Marks the profile as having its files replaced (no Play meanwhile), and unmarks it. */
  hold?: (profileId: string, on: boolean) => void;
  /** Takes a snapshot of mods and config before the account's copy replaces them. */
  snapshot: (profile: Profile, label: string) => Promise<{ id: string }>;
  /** Puts that snapshot's mods and config back (a download that failed halfway). */
  restore: (profile: Profile, snapshotId: string) => Promise<void>;
  /** Settings a new profile starts with (the default memory). */
  defaults: () => Partial<Profile>;
  /** Puts a new profile into the list and selects it. */
  add: (profile: Profile) => void;
  linksFile: string;
  tempDir: string;
}

export interface CloudStatus {
  signedIn: boolean;
  link?: CloudLink;
  remote?: CloudProfile;
  action?: CloudAction;
  localChanged?: boolean;
  /** How many things the copy leaves alone. */
  skipped: number;
}

export function registerCloudProfiles(deps: CloudDeps) {
  const { handle } = deps;
  const links = new CloudLinks(deps.linksFile);
  /** Profiles being uploaded or downloaded: a second click waits for the first. */
  const busy = new Set<string>();
  const profileById = (id: string) => {
    const profile = deps.profiles().find((p) => p.id === id);
    if (!profile) throw new Error(t('Nie znaleziono profilu.'));
    return profile;
  };
  const tempFile = async () => {
    await fs.mkdir(deps.tempDir, { recursive: true });
    return path.join(deps.tempDir, `${randomUUID()}.mrpack`);
  };
  async function locked<T>(profileId: string, work: () => Promise<T>): Promise<T> {
    if (busy.has(profileId)) throw new Error(t('Ten profil właśnie się synchronizuje.'));
    busy.add(profileId);
    try {
      return await work();
    } finally {
      busy.delete(profileId);
    }
  }

  /** The session with the account it belongs to (asked once for each session): choosing another Minecraft account may switch it. */
  let known: { token: string; owner: string } | undefined;
  async function session(): Promise<{ server: string; token: string; owner: string }> {
    const now = deps.session();
    if (known?.token !== now.token) known = { token: now.token, owner: await accountId(now.server, now.token) };
    return { ...now, owner: known.owner };
  }

  async function status(profileId: string): Promise<CloudStatus> {
    const profile = profileById(profileId);
    const skipped = profile.cloudSkip?.length ?? 0;
    if (!deps.signedIn()) return { signedIn: false, link: await links.get(profileId), skipped };
    const { server, token, owner } = await session();
    const link = await links.get(profileId, owner);
    if (!link) return { signedIn: true, skipped };
    const remote = await cloudInfo(server, token, link.cloudId);
    // a link from an older launcher: the copy is on this account, so the link is this account's
    const now = remote && !link.owner ? await links.get(profileId, owner) : undefined;
    if (now && !now.owner) await links.set(profileId, { ...now, owner });
    const localChanged = await changedSince(deps.gameDir(profile), profile, link);
    return { signedIn: true, link, remote, localChanged, skipped, action: cloudAction(link, remote, localChanged) };
  }

  /** Packs and uploads; a conflict is an answer (the page asks the player), not an error. `only`: to this account, or not at all. */
  async function upload(profileId: string, force: boolean, only?: string): Promise<{ conflict?: CloudProfile; profile?: CloudProfile }> {
    const profile = profileById(profileId);
    if (deps.running(profileId)) throw new Error(t('Zamknij grę tego profilu przed synchronizacją.'));
    const { owner, ...account } = await session();
    if (only && owner !== only) return {};
    return locked(profileId, async () => {
      const linked = await links.get(profileId, owner);
      const link = linked ?? { cloudId: newCloudId(), revision: 0, syncedAt: 0, settingsHash: '', auto: true };
      const task = deps.startTask(t('Zapisywanie na koncie: {0}', profile.name));
      const file = await tempFile();
      // changes made while packing count as newer than this copy
      const startedAt = Date.now();
      const sentSettings = settingsHash(profile);
      try {
        const { gameVersion } = await deps.pack(profile, file, CLOUD_PARTS, task.progress);
        task.progress(t('Wysyłanie na serwer'), 0, 1);
        const saved = await uploadCloud({ ...account, id: link.cloudId, file, name: profile.name, gameVersion, loader: profile.loader, base: link.revision, force });
        // the link as it is now: automatic sync may have been turned off meanwhile, and a link removed stays removed
        const now = linked ? await links.get(profileId, owner) : link;
        if (now) await links.set(profileId, { ...now, revision: saved.revision, syncedAt: startedAt, settingsHash: sentSettings, owner });
        task.finish(true, t('Profil {0} jest zapisany na koncie.', profile.name));
        return { profile: saved };
      } catch (err) {
        if (err instanceof CloudError && err.code === 'cloud_conflict') {
          task.finish(false, t('Profil {0} zmienił się na koncie z innego komputera: wybierz, którą wersję zostawić.', profile.name), profileId, 0, 'cloud');
          return { conflict: await cloudInfo(account.server, account.token, link.cloudId) };
        }
        task.finish(false, t('Nie udało się zapisać profilu na koncie: {0}', (err as Error).message));
        throw err;
      } finally {
        await fs.rm(file, { force: true }).catch(() => {});
      }
    });
  }

  /** Replaces the local profile with the account's copy (after a snapshot of mods and config). */
  async function download(profileId: string): Promise<void> {
    const profile = profileById(profileId);
    if (deps.running(profileId)) throw new Error(t('Zamknij grę tego profilu przed synchronizacją.'));
    const { server, token, owner } = await session();
    const link = await links.get(profileId, owner);
    if (!link) throw new Error(t('Ten profil nie jest zapisany na koncie.'));
    await locked(profileId, async () => {
      // the game may have been started while this waited behind an upload: its files are not replaced under it
      // (asked before the hold, which itself counts as busy)
      if (deps.running(profileId)) throw new Error(t('Zamknij grę tego profilu przed synchronizacją.'));
      deps.hold?.(profileId, true);
      const task = deps.startTask(t('Pobieranie z konta: {0}', profile.name));
      const file = await tempFile();
      /** The snapshot taken just before the files were replaced, while they are being replaced. */
      let replacing: { id: string } | undefined;
      try {
        task.progress(t('Pobieranie z serwera'), 0, 1);
        const revision = await downloadCloud(server, token, link.cloudId, file);
        task.progress(t('Zapisywanie migawki profilu'), 0, 1);
        replacing = await deps.snapshot(profile, t('Przed pobraniem z konta'));
        await installInto(profile, deps.gameDir(profile), file, task.progress);
        replacing = undefined;
        // taken before saving: what the player changes from now on counts as newer
        const synced = { revision, syncedAt: Date.now(), settingsHash: settingsHash(profile) };
        await deps.persist();
        const now = await links.get(profileId, owner);
        if (now) await links.set(profileId, { ...now, ...synced, owner });
        task.finish(true, t('Profil {0} ma teraz wersję z konta.', profile.name), profile.id);
      } catch (err) {
        // the old mods were already deleted when a download failed: the snapshot puts them back
        const restored = !!replacing && await deps.restore(profile, replacing.id).then(() => true, () => false);
        const message = (err as Error).message + (restored ? ` ${t('Poprzednie mody i konfiguracja wróciły z migawki.')}` : '');
        task.finish(false, t('Nie udało się pobrać profilu z konta: {0}', message));
        throw restored ? new Error(message) : err;
      } finally {
        deps.hold?.(profileId, false);
        await fs.rm(file, { force: true }).catch(() => {});
      }
    });
  }

  handle('cloud:status', (profileId: string) => status(profileId));
  handle('cloud:upload', (profileId: string, force?: boolean) => upload(profileId, !!force));
  handle('cloud:download', (profileId: string) => download(profileId));
  /** Turns the automatic upload after each game session on or off. */
  handle('cloud:setAuto', async (profileId: string, on: boolean) => {
    profileById(profileId);
    const { owner } = await session();
    const link = await links.get(profileId, owner);
    if (link) await links.set(profileId, { ...link, auto: !!on }, owner);
    return links.get(profileId, owner);
  });

  handle('cloud:files', async (profileId: string) => {
    const profile = profileById(profileId);
    const skip = profile.cloudSkip ?? [];
    return { files: await cloudFiles(deps.gameDir(profile), skip), skip };
  });
  handle('cloud:setSkip', async (profileId: string, skip: string[]) => {
    profileById(profileId).cloudSkip = cleanSkip(skip);
    await deps.persist();
  });

  /** The account's profiles, with the local profile each one is (when it is on this computer). */
  handle('cloud:list', async () => {
    const { server, token, owner } = await session();
    const res = await listCloud(server, token);
    const ids = new Set(deps.profiles().map((p) => p.id));
    const local: Record<string, string> = {};
    for (const [profileId, link] of Object.entries(await links.all(owner))) if (ids.has(profileId)) local[link.cloudId] = profileId;
    return { ...res, local };
  });
  /** A profile of the account as a new profile on this computer, synced from now on. */
  handle('cloud:restore', async (cloudId: string) => {
    if (!validCloudId(cloudId)) throw new Error(t('Tego profilu nie ma już na koncie.'));
    const { server, token, owner } = await session();
    const ids = new Set(deps.profiles().map((p) => p.id));
    for (const [profileId, link] of Object.entries(await links.all(owner))) {
      if (link.cloudId === cloudId && ids.has(profileId)) throw new Error(t('Ten profil jest już na tym komputerze: {0}.', profileById(profileId).name));
    }
    const task = deps.startTask(t('Pobieranie profilu z konta'));
    const file = await tempFile();
    let fresh: Profile | undefined;
    deps.making?.(true);
    try {
      task.progress(t('Pobieranie z serwera'), 0, 1);
      const revision = await downloadCloud(server, token, cloudId, file);
      const profile = (fresh = newProfile(deps.defaults()));
      await installInto(profile, deps.gameDir(profile), file, task.progress);
      profile.name = uniqueName(profile.name, deps.profiles().map((p) => p.name));
      deps.add(profile);
      await deps.persist();
      await links.set(profile.id, { cloudId, revision, syncedAt: Date.now(), settingsHash: settingsHash(profile), auto: true, owner });
      task.finish(true, t('Pobrano profil {0} z konta.', profile.name), profile.id);
      return profile.id;
    } catch (err) {
      // the half-filled folder of a profile never added would come back as a broken "Odzyskany profil"
      if (fresh && !deps.profiles().includes(fresh)) await fs.rm(deps.gameDir(fresh), { recursive: true, force: true }).catch(() => {});
      task.finish(false, t('Nie udało się pobrać profilu z konta: {0}', (err as Error).message));
      throw err;
    } finally {
      await fs.rm(file, { force: true }).catch(() => {});
      deps.making?.(false);
    }
  });
  handle('cloud:delete', async (cloudId: string) => {
    if (!validCloudId(cloudId)) return;
    const { server, token, owner } = await session();
    await deleteCloud(server, token, cloudId);
    for (const [profileId, link] of Object.entries(await links.all(owner))) if (link.cloudId === cloudId) await links.set(profileId, undefined, owner);
  });

  return {
    /** After a game session: profiles with automatic sync go to the account (a conflict is left for the player). */
    async afterGame(profileId: string): Promise<void> {
      if (!deps.signedIn() || busy.has(profileId)) return;
      const { owner } = await session();
      const link = await links.get(profileId, owner);
      if (!link?.auto) return;
      const now = await status(profileId);
      // an older launcher's link whose copy is not here: it may be another account's, so only the player sends it
      if (!link.owner && !now.remote) return;
      if (now.action === 'upload') await upload(profileId, false, owner);
      else if (now.action === 'conflict' || now.action === 'download') {
        const profile = profileById(profileId);
        // the card's button opens the profile and asks right away (the same as "Synchronizuj teraz")
        const message = now.action === 'download'
          ? t('Na koncie jest nowsza wersja profilu {0}, zapisana na innym komputerze.', profile.name)
          : t('Profil {0} zmienił się na koncie z innego komputera: wybierz, którą wersję zostawić.', profile.name);
        deps.startTask(t('Synchronizacja: {0}', profile.name)).finish(false, message, profileId, 0, 'cloud');
      }
    },
  };
}
