import AdmZip from 'adm-zip';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { downloadAll, fetchJson, sha1File, type DownloadTask, type ProgressFn } from './download';
import { keepDamaged, readJsonList } from './jsonList';
import { modLoaders, PresentMods, readModMeta } from './modcheck';
import { t } from '../shared/i18n';
import { inGame, keepsOldPacks, rootOf, sharedPacksRoot, sharesPacks } from './sharedPacks';
import { USER_AGENT } from '../shared/version';

const API = 'https://api.modrinth.com/v2';
// Modrinth asks every client to identify itself.
const HEADERS = { 'User-Agent': USER_AGENT };

export type ContentType = 'mod' | 'resourcepack' | 'shader';
/** Datapacks go into one world's datapacks/ folder (see worldFiles.ts), not into the profile's content folders. */
export type ProjectType = ContentType | 'modpack' | 'datapack';

export const FOLDERS: Record<ContentType, string> = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };

const get = <T>(url: string) => fetchJson<T>(url, { headers: HEADERS });
const post = <T>(url: string, body: unknown) =>
  fetchJson<T>(url, { method: 'POST', headers: { ...HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export interface ProjectHit {
  id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  iconUrl?: string;
  downloads: number;
  categories: string[];
  /** The project's page, for CurseForge projects (Modrinth's is built from the slug). */
  pageUrl?: string;
  /** CurseForge only: the author allows downloads only from CurseForge's site. */
  manualOnly?: boolean;
}

/** One picture of a project's gallery: a small one for the strip, the full one only for the viewer. */
export interface GalleryImage {
  thumb: string;
  full: string;
  title?: string;
  description?: string;
}

/** Only https pictures; anything else (or nothing) is left out, so the window never shows a broken link. */
const httpsUrl = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : undefined);
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/**
 * A Modrinth project's `gallery`: the featured picture first, then in the author's order
 * (`ordering`, the order given when equal). `url` is Modrinth's smaller copy, `raw_url` the original.
 */
export function modrinthGallery(project: { gallery?: unknown }): GalleryImage[] {
  const list = Array.isArray(project?.gallery) ? project.gallery : [];
  return list
    .map((g: Record<string, unknown>, i) => ({ g: g ?? {}, i }))
    .map(({ g, i }) => {
      const thumb = httpsUrl(g.url) ?? httpsUrl(g.raw_url);
      const full = httpsUrl(g.raw_url) ?? thumb;
      const order = typeof g.ordering === 'number' && Number.isFinite(g.ordering) ? g.ordering : 0;
      return { i, featured: g.featured === true, order, image: thumb && full ? { thumb, full, title: text(g.title), description: text(g.description) } : undefined };
    })
    .filter((x) => x.image)
    .sort((a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order || a.i - b.i)
    .map((x) => x.image!);
}

/** The pictures of a Modrinth project (an empty list when it has none). */
export async function projectGallery(projectId: string): Promise<GalleryImage[]> {
  return modrinthGallery(await get<{ gallery?: unknown }>(`${API}/project/${encodeURIComponent(projectId)}`));
}

export interface SearchOptions {
  query: string;
  type: ProjectType;
  gameVersion?: string;
  loader?: string;
  offset?: number;
}

export async function search({ query, type, gameVersion, loader, offset = 0 }: SearchOptions): Promise<{ hits: ProjectHit[]; total: number }> {
  const facets: string[][] = [[`project_type:${type}`]];
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  // loaders only matter for mods and modpacks
  if (loader && (type === 'mod' || type === 'modpack')) facets.push((type === 'mod' ? modLoaders(loader) : [loader]).map((l) => `categories:${l}`));
  const params = new URLSearchParams({
    query,
    facets: JSON.stringify(facets),
    limit: '20',
    offset: String(offset),
    index: query ? 'relevance' : 'downloads',
  });
  const res = await get<{ hits: Record<string, any>[]; total_hits: number }>(`${API}/search?${params}`);
  return { total: res.total_hits, hits: res.hits.map(searchHit) };
}

const searchHit = (h: Record<string, any>): ProjectHit => ({
  id: h.project_id,
  slug: h.slug,
  title: h.title,
  description: h.description,
  author: h.author,
  iconUrl: h.icon_url || undefined,
  downloads: h.downloads,
  categories: h.display_categories ?? h.categories ?? [],
});

/**
 * Projects by their ids, as search hits (with the author, which the projects route lacks), in the
 * order asked; ids Modrinth does not know are left out. For "Popularne wśród znajomych".
 */
export async function projectsByIds(ids: string[]): Promise<ProjectHit[]> {
  const wanted = [...new Set(ids.filter((id) => /^[A-Za-z0-9]{8}$/.test(id)))].slice(0, 100);
  if (!wanted.length) return [];
  const params = new URLSearchParams({ facets: JSON.stringify([wanted.map((id) => `project_id:${id}`)]), limit: String(wanted.length) });
  const res = await get<{ hits: Record<string, any>[] }>(`${API}/search?${params}`);
  const hits = res.hits.map(searchHit);
  return wanted.map((id) => hits.find((h) => h.id === id)).filter((h): h is ProjectHit => !!h);
}

interface ModrinthFile { url: string; filename: string; primary: boolean; size: number; hashes: { sha1: string; sha512?: string } }
interface ModrinthVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: 'release' | 'beta' | 'alpha';
  date_published: string;
  game_versions: string[];
  loaders: string[];
  downloads: number;
  files: ModrinthFile[];
  dependencies: { project_id: string | null; version_id: string | null; dependency_type: string }[];
}

/** One version of a project, as shown in the version picker. */
export interface VersionInfo {
  id: string;
  projectId: string;
  name: string;
  versionNumber: string;
  type: 'release' | 'beta' | 'alpha';
  date: string;
  gameVersions: string[];
  loaders: string[];
  downloads: number;
  /** CurseForge only: the author does not allow downloads outside CurseForge, so this file is fetched by hand from this page. */
  manualUrl?: string;
}

const toInfo = (v: ModrinthVersion): VersionInfo => ({
  id: v.id, projectId: v.project_id, name: v.name, versionNumber: v.version_number, type: v.version_type,
  date: v.date_published, gameVersions: v.game_versions, loaders: v.loaders, downloads: v.downloads,
});

/** Loaders Modrinth uses for each kind of content, for compatibility filters. */
function loadersFor(type: ContentType, loader?: string): string[] | undefined {
  if (type === 'mod') return loader ? modLoaders(loader) : undefined;
  if (type === 'resourcepack') return ['minecraft'];
  return ['iris', 'optifine', 'canvas', 'vanilla'];
}

/** Versions of a project, newest first; optionally only those for this game version / loader. */
export async function listVersions(projectId: string, filter: { gameVersion?: string; loaders?: string[] } = {}): Promise<VersionInfo[]> {
  const params = new URLSearchParams();
  if (filter.gameVersion) params.set('game_versions', JSON.stringify([filter.gameVersion]));
  if (filter.loaders) params.set('loaders', JSON.stringify(filter.loaders));
  const versions = await get<ModrinthVersion[]>(`${API}/project/${projectId}/version?${params}`);
  return versions.map(toInfo);
}

export async function listContentVersions(projectId: string, type: ProjectType, gameVersion?: string, loader?: string): Promise<VersionInfo[]> {
  if (type === 'modpack') return listVersions(projectId);
  if (type === 'datapack') return listVersions(projectId, { gameVersion, loaders: ['datapack'] });
  return listVersions(projectId, { gameVersion, loaders: loadersFor(type, loader) });
}

/** Newest version of a project that fits the game version (and loader, for mods). */
async function pickVersion(projectId: string, gameVersion: string, loader?: string): Promise<ModrinthVersion> {
  const params = new URLSearchParams({ game_versions: JSON.stringify([gameVersion]) });
  if (loader) params.set('loaders', JSON.stringify(modLoaders(loader)));
  const versions = await get<ModrinthVersion[]>(`${API}/project/${projectId}/version?${params}`);
  if (!versions.length) throw new Error(t('Brak wersji dla Minecraft {0}{1}.', gameVersion, loader ? ` (${loader})` : ''));
  return versions[0];
}

/**
 * A project (by slug or id) that has a version for this game version and loader,
 * or undefined when it doesn't exist or doesn't fit.
 */
export async function findFitting(slugOrId: string, gameVersion: string, loader?: string): Promise<{ projectId: string; slug: string; title: string; iconUrl?: string } | undefined> {
  try {
    const project = await get<{ id: string; slug: string; title: string; icon_url?: string; project_type: string }>(`${API}/project/${encodeURIComponent(slugOrId)}`);
    if (project.project_type !== 'mod') return undefined;
    await pickVersion(project.id, gameVersion, loader);
    return { projectId: project.id, slug: project.slug, title: project.title, iconUrl: project.icon_url };
  } catch {
    return undefined;
  }
}

/**
 * The newest fitting file of a mod, kept in `dir` (outside any mods/ folder) and reused
 * while it is still the newest. Without a connection the copy already there is used.
 */
export async function cachedModFile(slugOrId: string, gameVersion: string, loader: string, dir: string, now = Date.now()): Promise<string> {
  await fs.mkdir(dir, { recursive: true });
  const present = (await fs.readdir(dir)).filter((f) => f.endsWith('.jar'));
  // checked against Modrinth less than six hours ago: the Play click asks nothing
  const marker = path.join(dir, '.checked');
  const key = `${slugOrId}|${gameVersion}|${loader}`;
  const checked = await fs.readFile(marker, 'utf8').then((s) => JSON.parse(s) as { key?: string; at?: number; file?: string }, () => undefined);
  if (checked?.key === key && typeof checked.at === 'number' && now - checked.at >= 0 && now - checked.at < MOD_CHECK_MS && checked.file && present.length === 1 && present[0] === checked.file) {
    return path.join(dir, checked.file);
  }
  let version: ModrinthVersion;
  try {
    version = await pickVersion(slugOrId, gameVersion, loader);
  } catch (err) {
    if (present[0]) return path.join(dir, present[0]);
    throw err;
  }
  const file = version.files.find((f) => f.primary) ?? version.files[0];
  const dest = path.join(dir, path.basename(file.filename));
  if (!(present.includes(path.basename(dest)) && (await sha1File(dest)) === file.hashes.sha1)) {
    await downloadAll([{ url: file.url, dest, sha1: file.hashes.sha1, size: file.size }], undefined, { verifyHash: true });
  }
  // only one version in the folder, or Fabric would see the mod twice
  for (const f of present) if (f !== path.basename(dest) && !(await sameFile(path.join(dir, f), dest))) await fs.rm(path.join(dir, f), { force: true });
  await fs.writeFile(marker, JSON.stringify({ key, at: now, file: path.basename(dest) })).catch(() => undefined);
  return dest;
}
/** How long a mod file checked as the newest is trusted without asking Modrinth again. */
const MOD_CHECK_MS = 6 * 60 * 60_000;

/** Mod ids that are already installed (by Modrinth project id), so a pack doesn't reinstall them. */
export async function installedProjectIds(gameDir: string): Promise<Set<string>> {
  return new Set((await presentManifest(gameDir)).map((m) => m.projectId));
}

/** The notes whose files are really there (on or off): one the player deleted in the folder is not installed any more. */
export async function presentManifest(gameDir: string): Promise<ManifestEntry[]> {
  const manifest = await readManifest(gameDir);
  const files = new Set<string>();
  for (const [type, folder] of Object.entries(FOLDERS)) {
    for (const f of await fs.readdir(inGame(gameDir, folder)).catch(() => [] as string[])) files.add(`${type}:${f.replace(/\.disabled$/, '')}`);
  }
  return manifest.filter((m) => files.has(`${m.type}:${m.filename}`));
}

// ---------- installed content, tracked per instance ----------

export interface InstalledItem {
  type: ContentType;
  filename: string;
  enabled: boolean;
  title: string;
  projectId?: string;
  versionId?: string;
  versionNumber?: string;
  iconUrl?: string;
  /** Where projectId/versionId come from; Modrinth when unset. */
  source?: 'curseforge';
}

export interface ManifestEntry {
  type: ContentType; filename: string; projectId: string; versionId: string; versionNumber: string; title: string; iconUrl?: string; source?: 'curseforge';
  /**
   * true: the launcher installed it because another mod needed it; false: the player chose it (search, by hand, a
   * file the launcher only recognised). Missing in entries written by launchers before 0.9.45.
   */
  dependency?: boolean;
}

/** How a project being installed is marked: the player's choice, another mod's dependency, or as it was (updates). */
export type InstallRole = 'direct' | 'dependency' | 'keep';

/** The dependency mark of a newly written entry: the top project gets `role`, what it pulls in is a dependency unless it was there before. */
export function dependencyMark(top: boolean, role: InstallRole, before: ManifestEntry | undefined): { dependency?: boolean } {
  const mark = top ? (role === 'keep' ? before?.dependency : role === 'dependency') : before ? before.dependency : true;
  return mark === undefined ? {} : { dependency: mark };
}

const manifestPath = (gameDir: string) => path.join(gameDir, '.slashclient', 'content.json');

const readList = (root: string): Promise<ManifestEntry[]> => readJsonList<ManifestEntry>(manifestPath(root));

async function writeList(root: string, entries: ManifestEntry[]): Promise<void> {
  const file = manifestPath(root);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await keepDamaged(file);
  // written aside and moved in: a list cut short by a crash would read as an empty one
  const tmp = `${file}.${process.pid}.tmp`;
  const json = JSON.stringify(entries, null, 2);
  await fs.writeFile(tmp, json);
  // an antivirus holding the old list for a moment (Windows): written straight into it, an installed mod must not count as failed
  await fs.rename(tmp, file).catch(async () => {
    await fs.writeFile(file, json);
    await fs.rm(tmp, { force: true }).catch(() => {});
  });
}

const isPack = (m: ManifestEntry) => m.type === 'resourcepack';

/** What the launcher installed into a profile; a profile with shared resource packs has theirs from the shared list. */
export async function readManifest(gameDir: string): Promise<ManifestEntry[]> {
  const own = await readList(gameDir);
  return sharesPacks(gameDir) ? [...own.filter((m) => !isPack(m)), ...(await readList(sharedPacksRoot())).filter(isPack)] : own;
}

/** Changes to the lists go one after another (all profiles together: they may share the packs' list), or two installs would drop each other's notes. */
let listChanges: Promise<unknown> = Promise.resolve();
export function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const run = listChanges.then(change);
  listChanges = run.catch(() => undefined);
  return run;
}

/** Changes the list as it is at that moment, not as it was when a long download began. */
export function changeManifest(gameDir: string, change: (current: ManifestEntry[]) => ManifestEntry[]): Promise<void> {
  return inTurn(async () => saveManifest(gameDir, change(await readManifest(gameDir))));
}

export const writeManifest = (gameDir: string, entries: ManifestEntry[]): Promise<void> => changeManifest(gameDir, () => entries);

async function saveManifest(gameDir: string, entries: ManifestEntry[]): Promise<void> {
  if (!sharesPacks(gameDir)) return writeList(gameDir, entries);
  // the notes about the profile's own packs stay: they are there again once sharing is switched off
  const own = (await readList(gameDir)).filter(isPack);
  await writeList(gameDir, [...entries.filter((m) => !isPack(m)), ...own]);
  await writeList(sharedPacksRoot(), entries.filter(isPack));
}

/** The profile's notes about its own packs put on the shared list, for those just copied there (sharedPacks.ts). */
export function shareManifest(gameDir: string, copied: string[]): Promise<void> {
  return inTurn(async () => {
    const notes = (await readList(gameDir)).filter((m) => isPack(m) && copied.includes(m.filename));
    if (notes.length) await writeList(sharedPacksRoot(), mergeManifest(await readList(sharedPacksRoot()), notes));
  });
}

/** Everything in mods/, resourcepacks/ and shaderpacks/, including files added by hand. */
export async function listInstalled(gameDir: string): Promise<InstalledItem[]> {
  const manifest = await readManifest(gameDir);
  const out: InstalledItem[] = [];
  for (const [type, folder] of Object.entries(FOLDERS) as [ContentType, string][]) {
    const files = await fs.readdir(inGame(gameDir, folder)).catch(() => [] as string[]);
    for (const file of files) {
      if (file.startsWith('.')) continue;
      const enabled = !file.endsWith('.disabled');
      const filename = file.replace(/\.disabled$/, '');
      const entry = manifest.find((m) => m.type === type && m.filename === filename);
      out.push({ type, filename, enabled, title: entry?.title ?? filename.replace(/\.(jar|zip)$/, ''), projectId: entry?.projectId, versionId: entry?.versionId, versionNumber: entry?.versionNumber, iconUrl: entry?.iconUrl, source: entry?.source });
    }
  }
  return out.sort((a, b) => a.title.localeCompare(b.title, 'pl'));
}

/** Only bare file names inside the content folders are accepted, never paths. */
export function contentFile(gameDir: string, type: ContentType, filename: string): string {
  if (!FOLDERS[type] || filename !== path.basename(filename) || filename.startsWith('.')) throw new Error('Nieprawidłowa nazwa pliku');
  return inGame(gameDir, path.join(FOLDERS[type], filename));
}

export async function setEnabled(gameDir: string, type: ContentType, filename: string, enabled: boolean): Promise<void> {
  const file = contentFile(gameDir, type, filename);
  if (enabled) await fs.rename(`${file}.disabled`, file);
  else await fs.rename(file, `${file}.disabled`);
}

export async function removeContent(gameDir: string, type: ContentType, filename: string, replacedBy?: string): Promise<void> {
  const file = contentFile(gameDir, type, filename);
  // the new version took this very file's place: it only gets the new spelling
  if (replacedBy && await sameFile(file, replacedBy)) await fs.rename(file, replacedBy);
  else await fs.rm(file, { force: true });
  await fs.rm(`${file}.disabled`, { force: true });
  await changeManifest(gameDir, (current) => current.filter((m) => !(m.type === type && m.filename === filename)));
  if (replacedBy) await packFileUpdated(gameDir, type, filename, replacedBy);
}

/** A modpack's file updated on its own (`by`, also under the same name) stays the pack's: the pack's next version replaces it, not adds a second one next to it. */
export const packFileUpdated = (gameDir: string, type: ContentType, filename: string, by: string) => inTurn(() => replacePackFile(gameDir, `${FOLDERS[type]}/${filename}`, by));

async function replacePackFile(gameDir: string, rel: string, by: string): Promise<void> {
  const files = await readPackSnapshot(gameDir);
  const at = files.findIndex((f) => path.normalize(typeof f === 'string' ? f : f.path) === path.normalize(rel));
  if (at < 0) return;
  const now = path.posix.join(path.posix.dirname(rel), path.basename(by));
  files[at] = typeof files[at] === 'string' ? now : { path: now, sha1: await sha1File(by) };
  await writePackSnapshot(gameDir, files);
}

/** Whether two names are one file: on Windows and macOS "MyMod.jar" and "mymod.jar" are, on Linux not. */
export async function sameFile(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((file) => fs.stat(file, { bigint: true }).catch(() => undefined)));
  return !!x && !!y && x.ino === y.ino && x.dev === y.dev;
}

/** The file of a datapack to download: the given version, or the newest one for this game version. */
export async function datapackFile(projectId: string, gameVersion: string, versionId?: string) {
  const version = versionId ? await get<ModrinthVersion>(`${API}/version/${versionId}`) : await pickVersion(projectId, gameVersion, 'datapack');
  if (version.project_id !== projectId) throw new Error(t('Ta wersja nie należy do tego projektu.'));
  const project = await get<{ title: string; icon_url?: string }>(`${API}/project/${projectId}`);
  // datapacks are zip files; a version may also carry a mod jar of the same content
  const file = version.files.find((f) => f.primary && /\.zip$/i.test(f.filename)) ?? version.files.find((f) => /\.zip$/i.test(f.filename));
  if (!file) throw new Error(t('Ta wersja nie ma pliku datapacka (.zip).'));
  return {
    url: file.url, filename: path.basename(file.filename), sha1: file.hashes.sha1, size: file.size,
    projectId, versionId: version.id, versionNumber: version.version_number, title: project.title, iconUrl: project.icon_url,
  };
}

/** The file a resource pack install would take (the given version, or the newest for this game version), for its preview. */
export async function resourcePackFile(projectId: string, gameVersion: string, versionId?: string) {
  const version = versionId ? await get<ModrinthVersion>(`${API}/version/${versionId}`) : await pickVersion(projectId, gameVersion);
  if (version.project_id !== projectId) throw new Error(t('Ta wersja nie należy do tego projektu.'));
  const file = version.files.find((f) => f.primary) ?? version.files[0];
  return { url: file.url, filename: path.basename(file.filename), sha1: file.hashes.sha1, size: file.size, versionNumber: version.version_number };
}

const there = (file: string) => fs.access(file).then(() => true, () => false);

/**
 * Installs a project and, for mods, its required dependencies. Replaces older files of the same project.
 * Answers the titles that were installed, and those of the dependencies that could not be (no version for this
 * game version, a failed download): the mod itself stays, the player hears what it lacks.
 */
export async function installProject(
  gameDir: string,
  projectId: string,
  type: ContentType,
  gameVersion: string,
  loader: string | undefined,
  onProgress?: ProgressFn,
  /** Install exactly this version of the project (dependencies still get their newest fitting version). */
  versionId?: string,
  role: InstallRole = 'direct',
): Promise<{ installed: string[]; missing: string[] }> {
  let manifest = await presentManifest(gameDir);
  const added: ManifestEntry[] = [];
  const installed: string[] = [];
  const missing: string[] = [];
  const queue = [projectId];
  const seen = new Set<string>();
  const present = new PresentMods(gameDir);
  const install = async (id: string) => {
    const version = id === projectId && versionId
      ? await get<ModrinthVersion>(`${API}/version/${versionId}`)
      : await pickVersion(id, gameVersion, type === 'mod' ? loader : undefined);
    const project = await get<{ id: string; title: string; icon_url?: string }>(`${API}/project/${id}`);
    // against the project's own id: `id` may be its slug
    if (version.project_id !== project.id) throw new Error(t('Ta wersja nie należy do tego projektu.'));
    const file = version.files.find((f) => f.primary) ?? version.files[0];
    const dest = contentFile(gameDir, type, path.basename(file.filename));

    // the previous file of this project, if any (a disabled mod stays disabled after an update)
    let keepDisabled = false;
    const previous = manifest.filter((m) => m.projectId === id && m.filename !== file.filename);
    for (const old of previous) keepDisabled ||= await there(`${contentFile(gameDir, old.type, old.filename)}.disabled`);
    // the new version may come under the same file name
    if (!previous.length) keepDisabled = !(await there(dest)) && (await there(`${dest}.disabled`));
    await downloadAll([{ url: file.url, dest, sha1: file.hashes.sha1, size: file.size }], onProgress, { verifyHash: true });
    // dropped only now: a failed download leaves the player the version they had
    const gone = type === 'resourcepack' && keepsOldPacks(gameDir) ? [] : previous;
    for (const old of gone) await removeContent(gameDir, old.type, old.filename, dest).catch(() => {});
    // a dependency the profile already has (another version, from a modpack or the other site): not twice
    if (type === 'mod' && id !== projectId && await present.duplicateOf(path.basename(dest))) {
      await fs.rm(dest, { force: true });
      return;
    }
    if (type === 'mod') await present.add(path.basename(dest));
    await packFileUpdated(gameDir, type, path.basename(dest), dest);
    if (keepDisabled) await fs.rename(dest, `${dest}.disabled`);

    const entry: ManifestEntry = {
      type, filename: path.basename(file.filename), projectId: id, versionId: version.id, versionNumber: version.version_number, title: project.title, iconUrl: project.icon_url,
      ...dependencyMark(id === projectId, role, manifest.find((m) => m.projectId === id)),
    };
    manifest = [...manifest.filter((m) => !gone.includes(m) && !(m.type === type && m.filename === entry.filename)), entry];
    added.push(entry);
    installed.push(project.title);

    if (type === 'mod') {
      for (const dep of version.dependencies) {
        if (dep.dependency_type === 'required' && dep.project_id && !manifest.some((m) => m.projectId === dep.project_id)) queue.push(dep.project_id);
      }
    }
  };
  // (grows while it is walked)
  for (const id of queue) {
    if (seen.has(id)) continue;
    seen.add(id);
    try {
      await install(id);
    } catch (err) {
      if (id === projectId) throw err;
      missing.push(await get<ProjectSummary>(`${API}/project/${id}`).then((p) => p.title, () => id));
    }
  }
  // only what is new: what the player removed meanwhile must not come back to the list
  await changeManifest(gameDir, (current) => mergeManifest(current, added));
  return { installed, missing };
}

export function mergeManifest(current: ManifestEntry[], updated: ManifestEntry[]): ManifestEntry[] {
  const byKey = new Map(current.map((m) => [`${m.type}:${m.filename}`, m]));
  for (const m of updated) byKey.set(`${m.type}:${m.filename}`, m);
  return [...byKey.values()];
}

// ---------- updates ----------

export interface UpdateInfo {
  type: ContentType;
  filename: string;
  projectId: string;
  title: string;
  currentVersion: string;
  latestVersionId: string;
  latestVersion: string;
  source?: 'curseforge';
}

interface ProjectSummary { id: string; title: string; icon_url?: string }

/** Every content file with its SHA1, including disabled ones. */
async function hashedFiles(gameDir: string) {
  const out: { type: ContentType; filename: string; sha1: string }[] = [];
  for (const [type, folder] of Object.entries(FOLDERS) as [ContentType, string][]) {
    for (const file of await fs.readdir(inGame(gameDir, folder)).catch(() => [] as string[])) {
      if (file.startsWith('.') || !/\.(jar|zip)(\.disabled)?$/.test(file)) continue;
      out.push({ type, filename: file.replace(/\.disabled$/, ''), sha1: await sha1File(inGame(gameDir, path.join(folder, file))) });
    }
  }
  return out;
}

/**
 * Finds newer versions of everything installed, by asking Modrinth about each
 * file's SHA1 (so mods added by hand or by a modpack are recognised too). Files
 * Modrinth knows but the launcher didn't track yet get a proper name and icon.
 */
export async function checkUpdates(gameDir: string, gameVersion: string, loader: string | undefined): Promise<UpdateInfo[]> {
  const files = await hashedFiles(gameDir);
  if (!files.length) return [];
  const hashes = files.map((f) => f.sha1);
  const current = await post<Record<string, ModrinthVersion>>(`${API}/version_files`, { hashes, algorithm: 'sha1' });

  // adopt files Modrinth recognises into the manifest
  const manifest = await readManifest(gameDir);
  const unknown = files.filter((f) => current[f.sha1] && !manifest.some((m) => m.type === f.type && m.filename === f.filename));
  if (unknown.length) {
    const ids = [...new Set(unknown.map((f) => current[f.sha1].project_id))];
    const projects = await get<ProjectSummary[]>(`${API}/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`);
    const adopted: ManifestEntry[] = [];
    for (const f of unknown) {
      const v = current[f.sha1];
      const p = projects.find((x) => x.id === v.project_id);
      // put there by the player (or a modpack), not pulled in as a dependency: never offered as a leftover library
      adopted.push({ type: f.type, filename: f.filename, projectId: v.project_id, versionId: v.id, versionNumber: v.version_number, title: p?.title ?? f.filename, iconUrl: p?.icon_url, dependency: false });
    }
    manifest.push(...adopted);
    // a note written meanwhile knows more than this one
    await changeManifest(gameDir, (current) => mergeManifest(adopted, current));
  }

  // files installed from CurseForge are checked there (curseforge.ts), not here
  const fromCurseForge = new Set(manifest.filter((m) => m.source === 'curseforge').map((m) => `${m.type}:${m.filename}`));
  // never "update" a stable release to a beta or alpha: each file only gets versions at least as stable as it is
  const CHANNELS: Record<string, string[]> = { release: ['release'], beta: ['release', 'beta'], alpha: ['release', 'beta', 'alpha'] };
  const updates: UpdateInfo[] = [];
  for (const type of Object.keys(FOLDERS) as ContentType[]) {
    for (const [channel, versionTypes] of Object.entries(CHANNELS)) {
      const ofType = files.filter((f) => f.type === type && current[f.sha1] && !fromCurseForge.has(`${f.type}:${f.filename}`) && (current[f.sha1].version_type ?? 'release') === channel);
      if (!ofType.length) continue;
      const latest = await post<Record<string, ModrinthVersion>>(`${API}/version_files/update`, {
        hashes: ofType.map((f) => f.sha1), algorithm: 'sha1', loaders: loadersFor(type, loader), game_versions: [gameVersion], version_types: versionTypes,
      });
      for (const f of ofType) {
        const now = current[f.sha1];
        const next = latest[f.sha1];
        if (!next || next.id === now.id) continue;
        // shared packs: the version for this game version is there already, next to another profile's
        if (type === 'resourcepack' && files.some((o) => current[o.sha1]?.id === next.id)) continue;
        const entry = manifest.find((m) => m.type === type && m.filename === f.filename);
        updates.push({
          type, filename: f.filename, projectId: now.project_id, title: entry?.title ?? f.filename,
          currentVersion: now.version_number, latestVersionId: next.id, latestVersion: next.version_number,
        });
      }
    }
  }
  return updates;
}

// ---------- modpacks (.mrpack) ----------

export interface ModpackInfo {
  name: string;
  gameVersion: string;
  loader: 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge';
  loaderVersion: string;
}

interface MrpackIndex {
  name: string;
  files: { path: string; hashes: { sha1: string }; downloads: string[]; fileSize: number; env?: { client?: string } }[];
  dependencies: Record<string, string>;
}

/** Joins `rel` onto `root`, refusing anything that would escape it ("../", absolute paths). */
export function safeJoin(root: string, rel: string): string {
  const full = path.resolve(root, rel);
  if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error(t('Niebezpieczna ścieżka w modpacku: {0}', rel));
  return full;
}

/** Where a modpack's file goes: into the game folder, or the shared packs of a profile that has them. */
export const packDest = (gameDir: string, rel: string) => safeJoin(rootOf(gameDir, rel), rel);

/**
 * The file a modpack's own file is written to: a mod or pack the player switched off stays off, only newer.
 * Undefined: left alone, for a shared resource pack of that name is there and other profiles use it.
 */
export async function packTarget(gameDir: string, rel: string): Promise<string | undefined> {
  const dest = packDest(gameDir, rel);
  const on = await there(dest);
  const off = !on && /\.(jar|zip)$/i.test(rel) && await there(`${dest}.disabled`);
  if ((on || off) && rootOf(gameDir, rel) !== gameDir) return undefined;
  return off ? `${dest}.disabled` : dest;
}

/** A mod file's own id (undefined: no such file, or not a mod). */
export async function modIdOf(file: string): Promise<string | undefined> {
  const data = await fs.readFile(file).catch(() => undefined);
  return data && readModMeta(data, path.basename(file))?.ids[0];
}

/**
 * Before a modpack update: files the old version installed and the new one does not ship go. Answers the ids of
 * the mods among them the player had switched off, for a new version of such a mod often has another file name.
 * `later` collects the files outside mods/ instead (resource packs, shaders…): the snapshot an update that failed
 * goes back to does not hold them, so they go only once the new version is in place (dropFiles).
 */
export async function dropOldPackFiles(gameDir: string, kept: (rel: string) => boolean, later?: string[]): Promise<Set<string>> {
  const off = new Set<string>();
  for (const entry of await readPackSnapshot(gameDir)) {
    const { path: rel, sha1 } = typeof entry === 'string' ? { path: entry, sha1: undefined } : entry;
    // a shared resource pack may be another profile's too: an update of this one never takes it away
    if (kept(rel) || rootOf(gameDir, rel) !== gameDir) continue;
    const file = safeJoin(gameDir, rel);
    // the player put a file of their own under this name: it stays
    const changed = async (f: string) => (await there(f)) && (await sha1File(f)) !== sha1;
    if (sha1 && ((await changed(file)) || (await changed(`${file}.disabled`)))) continue;
    if (later && !/^mods[\\/]/i.test(path.normalize(rel))) {
      later.push(rel);
      continue;
    }
    const id = /\.jar$/i.test(rel) && !(await there(file)) ? await modIdOf(`${file}.disabled`) : undefined;
    if (id) off.add(id);
    await fs.rm(file, { force: true });
    await fs.rm(`${file}.disabled`, { force: true });
  }
  return off;
}

/** The old version's files left for the end of an update, except those the new one brought under the same name (in any case: often one file). */
export async function dropFiles(gameDir: string, files: string[], brought: Iterable<string>): Promise<void> {
  const plain = (rel: string) => path.normalize(rel).toLowerCase();
  const stay = new Set([...brought].map(plain));
  for (const rel of files) {
    if (stay.has(plain(rel))) continue;
    await fs.rm(safeJoin(gameDir, rel), { force: true });
    await fs.rm(safeJoin(gameDir, `${rel}.disabled`), { force: true });
  }
}

/** The mods switched off before the update, switched off again in the new version. */
export async function switchOffAgain(gameDir: string, placed: string[], off: Set<string>): Promise<void> {
  if (!off.size) return;
  for (const rel of placed) {
    if (!/\.jar$/i.test(rel)) continue;
    const file = safeJoin(gameDir, rel);
    const id = await modIdOf(file);
    if (id && off.has(id)) await fs.rename(file, `${file}.disabled`);
  }
}

/** Mods and packs a modpack carries inside itself instead of as a link. Its configs are not counted: those the player may have changed. */
export const isBundled = (rel: string) => /^(mods|resourcepacks|shaderpacks)\/.+\.(jar|zip)$/i.test(rel);

/** Reads a .mrpack, downloads its files into `gameDir` and copies its overrides. */
export type StageProgress = (stage: string, done: number, total: number, stats?: { bytes: number; totalBytes: number; speed: number }) => void;

/**
 * `include` (by path in the game folder) leaves out parts the player unticked when importing a profile;
 * `update` moves a modpack to another version, `off` being the ids of mods to leave switched off.
 */
export async function installMrpack(mrpack: string, gameDir: string, onStage?: StageProgress, include: (rel: string) => boolean = () => true, update?: { off: Set<string> }): Promise<ModpackInfo> {
  const zip = new AdmZip(mrpack);
  const indexEntry = zip.getEntry('modrinth.index.json');
  if (!indexEntry) throw new Error('To nie jest modpack Modrinth (.mrpack).');
  const index = JSON.parse(indexEntry.getData().toString('utf8')) as MrpackIndex;
  const deps = index.dependencies;

  await fs.mkdir(gameDir, { recursive: true });
  const placed: string[] = [];
  const tasks: DownloadTask[] = [];
  for (const f of index.files) {
    if (f.env?.client === 'unsupported' || !include(f.path)) continue;
    const url = f.downloads.find((u) => u.startsWith('https://'));
    if (!url) throw new Error(t('Brak adresu pobierania dla {0}', f.path));
    placed.push(path.normalize(f.path));
    const dest = await packTarget(gameDir, f.path);
    if (dest) tasks.push({ url, dest, sha1: f.hashes.sha1, size: f.fileSize });
  }
  await downloadAll(tasks, (d, n, s) => onStage?.(t('Pobieranie plików'), d, n, s), { verifyHash: true });

  const overrides = zip.getEntries().filter((e) => !e.isDirectory && /^(overrides|client-overrides)\//.test(e.entryName) && include(e.entryName.replace(/^[^/]+\//, '')))
    // the client's own files win over the shared ones (the .mrpack format), whatever order the zip keeps them in
    .sort((a, b) => Number(a.entryName.startsWith('client-')) - Number(b.entryName.startsWith('client-')));
  const bundled = new Map<string, PackFile>();
  const keeps = playerKeeps(gameDir);
  let copied = 0;
  for (const entry of overrides) {
    onStage?.(t('Kopiowanie konfiguracji'), copied++, overrides.length);
    const m = entry.entryName.match(/^(overrides|client-overrides)\/(.+)$/);
    if (!m) continue;
    if (update && await keeps(m[2])) continue;
    const dest = await packTarget(gameDir, m[2]);
    if (!dest) continue;
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const data = entry.getData();
    await fs.writeFile(dest, data);
    if (isBundled(m[2])) bundled.set(m[2], { path: m[2], sha1: createHash('sha1').update(data).digest('hex') });
  }

  // remember what this pack version installed, so an update can remove files it no longer ships
  await fs.mkdir(path.join(gameDir, '.slashclient'), { recursive: true });
  await writePackSnapshot(gameDir, [...placed, ...bundled.values()]);
  if (update) await switchOffAgain(gameDir, [...placed, ...bundled.keys()], update.off);

  return {
    name: index.name,
    gameVersion: deps.minecraft,
    loader: deps['fabric-loader'] ? 'fabric' : deps['quilt-loader'] ? 'quilt' : deps.neoforge ? 'neoforge' : deps.forge ? 'forge' : 'vanilla',
    loaderVersion: deps['fabric-loader'] ?? deps['quilt-loader'] ?? deps.neoforge ?? deps.forge ?? '',
  };
}

/**
 * On an update the pack's copy never replaces a world the player already has, nor their keybinds, video settings or
 * server list. Each is looked for once, before the pack's first file of it: a new world is not the player's after its first file.
 */
export function playerKeeps(gameDir: string): (rel: string) => Promise<boolean> {
  const had = new Map<string, Promise<boolean>>();
  return async (rel) => {
    const parts = rel.split(/[\\/]/);
    const own = parts[0] === 'saves' && parts.length > 2 ? parts.slice(0, 2).join('/') : ['options.txt', 'optionsof.txt', 'servers.dat'].includes(rel) ? rel : '';
    if (!own) return false;
    if (!had.has(own)) had.set(own, there(safeJoin(gameDir, own)));
    return had.get(own)!;
  };
}

/** A file of the pack: a path, or for one it carried inside itself the path with its checksum (older launchers skip these). */
export type PackFile = string | { path: string; sha1: string };

export const packSnapshot = (gameDir: string) => path.join(gameDir, '.slashclient', 'modpack-files.json');

/** What the installed pack version placed; none when the list is missing or cut short (the update then removes nothing). */
export async function readPackSnapshot(gameDir: string): Promise<PackFile[]> {
  try {
    const list: unknown = JSON.parse(await fs.readFile(packSnapshot(gameDir), 'utf8'));
    return Array.isArray(list) ? list.filter((p): p is PackFile => typeof p === 'string' || (typeof p?.path === 'string' && typeof p.sha1 === 'string')) : [];
  } catch {
    return [];
  }
}

/** The list written aside and put in place at once, so a crash mid-write never leaves it cut short. */
export async function writePackSnapshot(gameDir: string, files: PackFile[]) {
  const to = packSnapshot(gameDir);
  await fs.mkdir(path.dirname(to), { recursive: true });
  const tmp = `${to}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(files));
  await fs.rename(tmp, to);
}

/**
 * Updates (or changes the version of) a modpack in place: files the old version
 * installed but the new one doesn't ship are removed, then the new version is installed
 * over it (its config overrides replace the old ones; worlds and the player's own files stay).
 */
export async function updateMrpack(mrpack: string, gameDir: string, onStage?: StageProgress): Promise<ModpackInfo> {
  const zip = new AdmZip(mrpack);
  const indexEntry = zip.getEntry('modrinth.index.json');
  if (!indexEntry) throw new Error('To nie jest modpack Modrinth (.mrpack).');
  const index = JSON.parse(indexEntry.getData().toString('utf8')) as MrpackIndex;
  const keep = new Set(index.files.filter((f) => f.env?.client !== 'unsupported').map((f) => path.normalize(f.path)));
  for (const e of zip.getEntries()) {
    const rel = e.entryName.replace(/^(client-)?overrides\//, '');
    if (rel !== e.entryName && isBundled(rel)) keep.add(path.normalize(rel));
  }
  const later: string[] = [];
  const off = await dropOldPackFiles(gameDir, (rel) => keep.has(path.normalize(rel)), later);
  const info = await installMrpack(mrpack, gameDir, onStage, undefined, { off });
  await dropFiles(gameDir, later, [...keep, ...zip.getEntries().map((e) => e.entryName.replace(/^(client-)?overrides\//, ''))]);
  return info;
}

/** Downloads a modpack's .mrpack (the given version, or the newest) to a temp file. */
export async function downloadModpack(projectId: string, onProgress?: ProgressFn, versionId?: string): Promise<{ file: string; version: VersionInfo }> {
  onProgress?.(0, 1, { bytes: 0, totalBytes: 0, speed: 0 });
  const version = versionId
    ? await get<ModrinthVersion>(`${API}/version/${versionId}`)
    : (await get<ModrinthVersion[]>(`${API}/project/${projectId}/version`))[0];
  if (version && version.project_id !== projectId) throw new Error(t('Ta wersja nie należy do tego projektu.'));
  const file = version?.files.find((f) => f.filename.endsWith('.mrpack'));
  if (!file) throw new Error('Ten modpack nie ma pliku .mrpack.');
  const dest = path.join(os.tmpdir(), `slashclient-${version.id}.mrpack`);
  await downloadAll([{ url: file.url, dest, sha1: file.hashes.sha1, size: file.size }], onProgress, { verifyHash: true });
  return { file: dest, version: toInfo(version) };
}

/** Recognises an imported .mrpack file as a Modrinth modpack version (by its SHA1), so it can be updated later. */
export async function identifyModpack(file: string): Promise<VersionInfo | undefined> {
  const sha1 = await sha1File(file);
  const found = await post<Record<string, ModrinthVersion>>(`${API}/version_files`, { hashes: [sha1], algorithm: 'sha1' }).catch(() => ({}));
  const version = (found as Record<string, ModrinthVersion>)[sha1];
  return version ? toInfo(version) : undefined;
}

/** The newest version of a modpack, preferring full releases over betas. */
export async function latestModpackVersion(projectId: string): Promise<VersionInfo | undefined> {
  const versions = await listVersions(projectId);
  return versions.find((v) => v.type === 'release') ?? versions[0];
}

// ---------- exporting a profile ----------

/** Download links of the files Modrinth hosts, by SHA1 (files it doesn't know are left out). */
export async function modrinthLinks(sha1s: string[]): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  for (let i = 0; i < sha1s.length; i += 500) {
    const found = await post<Record<string, ModrinthVersion>>(`${API}/version_files`, { hashes: sha1s.slice(i, i + 500), algorithm: 'sha1' });
    for (const [sha1, version] of Object.entries(found)) {
      const file = version.files.find((f) => f.hashes.sha1 === sha1);
      if (file?.url.startsWith('https://')) links.set(sha1, file.url);
    }
  }
  return links;
}
