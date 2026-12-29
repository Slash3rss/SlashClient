import AdmZip from 'adm-zip';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { downloadAll, httpMessage, netFetch, type DownloadTask, type ProgressFn } from './download';
import { modLoaders, PresentMods } from './modcheck';
import { fromCurseForge } from './importers';
import {
  changeManifest, contentFile, dependencyMark, dropFiles, dropOldPackFiles, FOLDERS, isBundled, mergeManifest, packFileUpdated, packTarget, playerKeeps, presentManifest, readManifest, readPackSnapshot, removeContent, switchOffAgain, writePackSnapshot,
  type ContentType, type GalleryImage, type InstallRole, type ManifestEntry, type ModpackInfo, type PackFile, type ProjectHit, type ProjectType, type StageProgress, type UpdateInfo, type VersionInfo,
} from './modrinth';
import { inGame, keepsOldPacks } from './sharedPacks';
import type { ManualFile } from './manualFiles';
import type { MoveVersion } from './versionMove';
import { t } from '../shared/i18n';

/**
 * CurseForge, next to Modrinth: search, mods/packs/shaders into a profile, modpacks as profiles.
 * The CurseForge API needs a key, so every call goes through the SlashClient server
 * (/v1/curseforge/..., see server/src/curseforge.ts), which adds it. Files whose author does
 * not allow downloads outside CurseForge come without a link: they are listed for the player
 * to fetch by hand from the file's page, never fetched some other way.
 */

let api = 'https://slashclient.pl/v1/curseforge';
/** The SlashClient server the calls go through (Settings → server address). */
export function setCurseForgeServer(serverUrl: string): void {
  api = `${serverUrl.replace(/\/$/, '')}/v1/curseforge`;
}

/** The server has no CurseForge key (or CurseForge refused it): the page shows CurseForge as unavailable. */
export class CurseForgeUnavailable extends Error {
  readonly code = 'curseforge_unavailable';
  constructor() {
    super(t('CurseForge jest teraz niedostępny w SlashClient. Modrinth działa normalnie.'));
  }
}

/** One call through the server; a body makes it a POST (the bulk lookups). */
async function request<T>(pathAndQuery: string, body?: unknown): Promise<T> {
  const url = `${api}${pathAndQuery}`;
  const res = await netFetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const code = await res.json().then((j: { error?: string }) => j?.error, () => undefined);
    // a SlashClient server from before CurseForge has no such address at all
    if (code === 'curseforge_unavailable' || (res.status === 404 && pathAndQuery.startsWith('/mods/search'))) throw new CurseForgeUnavailable();
    throw new Error(httpMessage(res.status, url));
  }
  return (await res.json()) as T;
}
const call = async <T>(pathAndQuery: string, body?: unknown) => (await request<{ data: T }>(pathAndQuery, body)).data;

// ---------- the API's shapes (only what is used) ----------

export interface CfMod {
  id: number;
  name: string;
  slug: string;
  summary: string;
  downloadCount: number;
  classId?: number;
  authors?: { name: string }[];
  logo?: { thumbnailUrl?: string; url?: string } | null;
  categories?: { name: string }[];
  links?: { websiteUrl?: string };
  allowModDistribution?: boolean | null;
  screenshots?: { url?: string; thumbnailUrl?: string; title?: string; description?: string }[] | null;
  /** The newest file for each game version, loader and kind of release; files from before loaders were noted have none: they are Forge's. */
  latestFilesIndexes?: { gameVersion: string; fileId: number; modLoader?: number | null }[];
}

export interface CfFile {
  id: number;
  modId: number;
  displayName: string;
  fileName: string;
  releaseType: 1 | 2 | 3;
  fileDate: string;
  fileLength: number;
  downloadCount: number;
  downloadUrl: string | null;
  gameVersions: string[];
  hashes: { value: string; algo: number }[];
  dependencies: { modId: number; relationType: number }[];
  isAvailable?: boolean;
}

/** CurseForge's "classes" (sections of the site). */
const DATAPACKS = 6945;
const CLASS: Record<ProjectType, number> = { mod: 6, resourcepack: 12, shader: 6552, modpack: 4471, datapack: DATAPACKS };
const LOADER_TYPE: Record<string, number> = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const LOADERS = ['forge', 'fabric', 'quilt', 'neoforge'];
const RELEASE: Record<number, VersionInfo['type']> = { 1: 'release', 2: 'beta', 3: 'alpha' };
const REQUIRED_DEPENDENCY = 3;
const SHA1 = 1;

const sha1Of = (f: CfFile) => f.hashes.find((h) => h.algo === SHA1)?.value.toLowerCase();
/** The project's page on curseforge.com (from the API, so no guessing of the section's address). */
const pageOf = (mod: Pick<CfMod, 'links'>) => mod.links?.websiteUrl?.startsWith('https://') ? mod.links.websiteUrl : undefined;
/** The site's section of each class, for a project the API gave no page address for. */
const SECTION: Record<number, string> = { 6: 'mc-mods', 12: 'texture-packs', 6552: 'shaders', 4471: 'modpacks', [DATAPACKS]: 'data-packs' };
/**
 * Where the player downloads a file the author keeps on CurseForge: the file's download page
 * (…/<section>/<slug>/download/<fileId>, like Prism Launcher), which starts the download right away.
 */
export const filePage = (mod: Pick<CfMod, 'links' | 'id'> & { slug?: string; classId?: number }, fileId: number) => {
  const section = mod.classId !== undefined ? SECTION[mod.classId] : undefined;
  const page = pageOf(mod) ?? (mod.slug && section ? `https://www.curseforge.com/minecraft/${section}/${mod.slug}` : `https://www.curseforge.com/projects/${mod.id}`);
  return `${page.replace(/\/$/, '')}/download/${fileId}`;
};
/** What a file downloaded by hand must be: its SHA-1 and size, so the launcher can recognise it among the player's downloads. */
const expected = (file: CfFile): Pick<ManualFile, 'sha1' | 'size'> => {
  const sha1 = sha1Of(file);
  return { ...(sha1 && /^[0-9a-f]{40}$/.test(sha1) ? { sha1 } : {}), ...(file.fileLength > 0 ? { size: file.fileLength } : {}) };
};

function toInfo(f: CfFile, mod?: Pick<CfMod, 'links' | 'id'>): VersionInfo {
  return {
    id: String(f.id),
    projectId: String(f.modId),
    name: f.displayName,
    versionNumber: f.displayName || f.fileName,
    type: RELEASE[f.releaseType] ?? 'release',
    date: f.fileDate,
    // gameVersions mixes game versions with loaders and sides ("1.20.1", "Fabric", "Client")
    gameVersions: f.gameVersions.filter((v) => /^\d/.test(v)).reverse(),
    loaders: f.gameVersions.map((v) => v.toLowerCase()).filter((v) => LOADERS.includes(v)),
    downloads: f.downloadCount,
    manualUrl: f.downloadUrl ? undefined : filePage(mod ?? { id: f.modId }, f.id),
  };
}

// ---------- search and versions ----------

export async function searchCurseForge(opts: { query: string; type: ProjectType; gameVersion?: string; loader?: string; offset?: number }): Promise<{ hits: ProjectHit[]; total: number }> {
  const params = new URLSearchParams({
    classId: String(CLASS[opts.type]),
    // 2 = popularity: CurseForge has no "relevance" order, popularity with the query works like it
    sortField: opts.query ? '2' : '6',
    sortOrder: 'desc',
    pageSize: '20',
    index: String(opts.offset ?? 0),
  });
  if (opts.query) params.set('searchFilter', opts.query);
  if (opts.gameVersion) params.set('gameVersion', opts.gameVersion);
  // Quilt runs Fabric mods too, and one search takes one loader
  // shortcut: a mod made only for Quilt is not found (none among the most popular); if one is asked for, let the server pass on modLoaderTypes
  const loader = opts.type === 'mod' && opts.loader === 'quilt' ? 'fabric' : opts.loader;
  if (loader && LOADER_TYPE[loader] && (opts.type === 'mod' || opts.type === 'modpack')) params.set('modLoaderType', String(LOADER_TYPE[loader]));
  const json = await request<{ data: CfMod[]; pagination?: { totalCount?: number } }>(`/mods/search?${params}`);
  return {
    // CurseForge never pages past 10 000 results
    total: Math.min(json.pagination?.totalCount ?? json.data.length, 10_000 - 20),
    hits: json.data.map(toHit),
  };
}

export function toHit(m: CfMod): ProjectHit {
  return {
    id: String(m.id),
    slug: m.slug,
    title: m.name,
    description: m.summary,
    author: m.authors?.[0]?.name ?? '',
    iconUrl: logoOf(m),
    downloads: m.downloadCount,
    categories: (m.categories ?? []).map((c) => c.name),
    pageUrl: pageOf(m),
    manualOnly: m.allowModDistribution === false || undefined,
  };
}

const getMod = (id: string | number) => call<CfMod>(`/mods/${Number(id)}`);

/**
 * A CurseForge project's `screenshots`, in the order the API gives (CurseForge has no "featured"
 * or order of its own): the thumbnail for the strip, the full picture for the viewer.
 */
export function curseForgeGallery(mod: Pick<CfMod, 'screenshots'>): GalleryImage[] {
  const https = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : undefined);
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  return (Array.isArray(mod?.screenshots) ? mod.screenshots : []).flatMap((s) => {
    const full = https(s?.url) ?? https(s?.thumbnailUrl);
    const thumb = https(s?.thumbnailUrl) ?? full;
    return thumb && full ? [{ thumb, full, title: text(s.title), description: text(s.description) }] : [];
  });
}

/** The pictures of a CurseForge project (through the SlashClient server, which passes the field on as it is). */
export const curseForgeScreenshots = async (projectId: string) => curseForgeGallery(await getMod(projectId));

const newestFirst = (files: CfFile[]) => files.filter((f) => f.isAvailable !== false).sort((a, b) => Date.parse(b.fileDate) - Date.parse(a.fileDate));

/** Files of a project, newest first; optionally only those for this game version / any of these loaders. */
async function listFiles(projectId: string | number, filter: { gameVersion?: string; loaders?: string[] } = {}): Promise<CfFile[]> {
  const types = (filter.loaders ?? []).flatMap((l) => LOADER_TYPE[l] ?? []);
  // one question takes one loader
  const answers = await Promise.all((types.length ? types : [undefined]).map((type) => {
    const params = new URLSearchParams({ pageSize: '50' });
    if (filter.gameVersion) params.set('gameVersion', filter.gameVersion);
    if (type) params.set('modLoaderType', String(type));
    return call<CfFile[]>(`/mods/${Number(projectId)}/files?${params}`);
  }));
  // a file for both Quilt and Fabric comes in both answers
  return newestFirst([...new Map(answers.flat().map((f) => [f.id, f])).values()]);
}

/**
 * The newest files (per loader and kind of release) of many projects for this game version, newest first: two questions
 * about all of them together, for one about each project would run into the server's limit in a big profile.
 */
async function newestFiles(projects: { id: number; loaders?: string[] }[], gameVersion: string): Promise<CfFile[]> {
  const mods = await bulk<CfMod>('/mods', 'modIds', [...new Set(projects.map((p) => p.id))]);
  const ids = projects.flatMap(({ id, loaders }) => (mods.find((m) => m.id === id)?.latestFilesIndexes ?? [])
    .filter((f) => f.gameVersion === gameVersion && (!loaders || loaders.some((l) => LOADER_TYPE[l] === (f.modLoader ?? LOADER_TYPE.forge))))
    .map((f) => f.fileId));
  return newestFirst(await bulk<CfFile>('/mods/files', 'fileIds', [...new Set(ids)]));
}

/** Only mods are filtered by loader; packs and shaders work with any. */
const loadersFor = (type: ProjectType, loader?: string) => (type === 'mod' && loader ? modLoaders(loader) : undefined);

export async function listCurseForgeVersions(projectId: string, type: ProjectType, gameVersion?: string, loader?: string): Promise<VersionInfo[]> {
  const [mod, files] = await Promise.all([getMod(projectId), type === 'modpack' ? listFiles(projectId) : listFiles(projectId, { gameVersion, loaders: loadersFor(type, loader) })]);
  return files.map((f) => toInfo(f, mod));
}

async function pickFile(projectId: string | number, type: ProjectType, gameVersion: string, loader?: string): Promise<CfFile> {
  const files = await listFiles(projectId, { gameVersion, loaders: loadersFor(type, loader) });
  if (!files.length) throw new Error(t('Brak wersji dla Minecraft {0}{1}.', gameVersion, loader ? ` (${loader})` : ''));
  return files[0];
}

/** One file of a project by its id; a file of another project is refused. */
async function getFile(projectId: string, fileId: string): Promise<CfFile> {
  const file = await call<CfFile>(`/mods/${Number(projectId)}/files/${Number(fileId)}`);
  if (file.modId !== Number(projectId)) throw new Error(t('Ta wersja nie należy do tego projektu.'));
  return file;
}

// ---------- mods, resource packs, shaders into a profile ----------

/** The file a resource pack install would take, for its preview; no `url` when the author keeps it on CurseForge's site. */
export async function curseForgePackFile(projectId: string, gameVersion: string, fileId?: string) {
  const file = fileId ? await getFile(projectId, fileId) : await pickFile(projectId, 'resourcepack', gameVersion);
  return { url: file.downloadUrl ?? undefined, filename: path.basename(file.fileName), sha1: sha1Of(file), size: file.fileLength, versionNumber: file.displayName || file.fileName };
}

export type { ManualFile } from './manualFiles';

const taskOf = (file: CfFile, dest: string): DownloadTask =>
  ({ url: file.downloadUrl!, dest, sha1: sha1Of(file), size: file.fileLength || undefined });

/**
 * Installs a CurseForge project and, for mods, its required dependencies, replacing older
 * files of the same project. Files the author keeps on CurseForge are returned in `manual`,
 * dependencies that could not be installed in `missing` (the mod itself stays, as in installProject).
 */
export async function installCurseForgeProject(
  gameDir: string,
  projectId: string,
  type: ContentType,
  gameVersion: string,
  loader: string | undefined,
  onProgress?: ProgressFn,
  fileId?: string,
  role: InstallRole = 'direct',
): Promise<{ installed: string[]; manual: ManualFile[]; missing: string[] }> {
  let manifest = await presentManifest(gameDir);
  const added: ManifestEntry[] = [];
  const installed: string[] = [];
  const manual: ManualFile[] = [];
  const missing: string[] = [];
  const queue = [projectId];
  const seen = new Set<string>();
  const present = new Set(await fs.readdir(inGame(gameDir, FOLDERS[type])).catch(() => [] as string[]));
  const presentMods = new PresentMods(gameDir);
  const install = async (id: string) => {
    const mod = await getMod(id);
    const file = id === projectId && fileId
      ? await getFile(id, fileId)
      : await pickFile(id, type, gameVersion, loader);
    const filename = path.basename(file.fileName);
    const dest = contentFile(gameDir, type, filename);

    if (!file.downloadUrl) {
      manual.push({ title: mod.name, fileName: filename, url: filePage(mod, file.id), folder: FOLDERS[type], ...expected(file) });
    } else if (id !== projectId && (present.has(filename) || present.has(`${filename}.disabled`))) {
      // a dependency that is already there under the same file name (e.g. from Modrinth)
    } else {
      let keepDisabled = false;
      const previous = manifest.filter((m) => m.source === 'curseforge' && m.projectId === id && m.filename !== filename);
      for (const old of previous) keepDisabled ||= await fs.access(`${contentFile(gameDir, old.type, old.filename)}.disabled`).then(() => true, () => false);
      // the new version may come under the same file name
      if (!previous.length) keepDisabled = !present.has(filename) && present.has(`${filename}.disabled`);
      await downloadAll([taskOf(file, dest)], onProgress, { verifyHash: true });
      // dropped only now: a failed download leaves the player the version they had
      const gone = type === 'resourcepack' && keepsOldPacks(gameDir) ? [] : previous;
      for (const old of gone) await removeContent(gameDir, old.type, old.filename, dest).catch(() => {});
      // a dependency the profile already has under another file (another version, from the modpack): not twice
      if (type === 'mod' && id !== projectId && await presentMods.duplicateOf(filename)) {
        await fs.rm(dest, { force: true });
        return;
      }
      if (type === 'mod') await presentMods.add(filename);
      await packFileUpdated(gameDir, type, filename, dest);
      if (keepDisabled) await fs.rename(dest, `${dest}.disabled`);
      const entry: ManifestEntry = {
        type, filename, projectId: id, versionId: String(file.id), versionNumber: file.displayName || filename, title: mod.name, iconUrl: mod.logo?.thumbnailUrl || undefined, source: 'curseforge',
        ...dependencyMark(id === projectId, role, manifest.find((m) => m.source === 'curseforge' && m.projectId === id)),
      };
      manifest = [...manifest.filter((m) => !gone.includes(m) && !(m.type === type && m.filename === filename)), entry];
      added.push(entry);
      installed.push(mod.name);
    }

    if (type === 'mod') {
      for (const dep of file.dependencies) {
        const depId = String(dep.modId);
        if (dep.relationType === REQUIRED_DEPENDENCY && !manifest.some((m) => m.source === 'curseforge' && m.projectId === depId)) queue.push(depId);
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
      missing.push(await getMod(id).then((m) => m.name, () => id));
    }
  }
  await changeManifest(gameDir, (current) => mergeManifest(current, added));
  return { installed, manual, missing };
}

/**
 * Newer files of everything installed from CurseForge, never moving a release to a beta
 * or alpha. (Modrinth's check by file hash skips these files.)
 */
export async function checkCurseForgeUpdates(gameDir: string, gameVersion: string, loader: string | undefined): Promise<UpdateInfo[]> {
  // one the player deleted in the folder must not come back as an update
  const tracked = (await presentManifest(gameDir)).filter((m) => m.source === 'curseforge');
  if (!tracked.length) return [];
  const [current, newest] = await Promise.all([
    bulk<CfFile>('/mods/files', 'fileIds', tracked.map((m) => Number(m.versionId))),
    newestFiles(tracked.map((m) => ({ id: Number(m.projectId), loaders: loadersFor(m.type, loader) })), gameVersion),
  ]);
  const updates: UpdateInfo[] = [];
  for (const entry of tracked) {
    const now = current.find((f) => String(f.id) === entry.versionId);
    const next = newest.find((f) => String(f.modId) === entry.projectId && f.releaseType <= (now?.releaseType ?? 1) && f.downloadUrl);
    // shared packs: the version for this game version is there already, next to another profile's
    if (entry.type === 'resourcepack' && tracked.some((m) => m.versionId === String(next?.id))) continue;
    if (!next || String(next.id) === entry.versionId || (now && Date.parse(next.fileDate) <= Date.parse(now.fileDate))) continue;
    updates.push({
      type: entry.type, filename: entry.filename, projectId: entry.projectId, title: entry.title,
      currentVersion: entry.versionNumber, latestVersionId: String(next.id), latestVersion: next.displayName || next.fileName, source: 'curseforge',
    });
  }
  return updates;
}

// ---------- moving a profile to another game version (versionMove.ts) ----------

/** A CurseForge file in the shape the version move works with (Modrinth's); its project id gets a `cf:` prefix. */
function moveVersionOf(f: CfFile): MoveVersion {
  const info = toInfo(f);
  const sha1 = sha1Of(f);
  return {
    id: String(f.id), project_id: `cf:${f.modId}`, version_number: info.versionNumber, version_type: info.type,
    game_versions: info.gameVersions, loaders: info.loaders, source: 'curseforge',
    files: f.downloadUrl && sha1 ? [{ url: f.downloadUrl, filename: path.basename(f.fileName), primary: true, size: f.fileLength, hashes: { sha1 } }] : [],
    dependencies: f.dependencies.filter((d) => d.relationType === REQUIRED_DEPENDENCY).map((d) => ({ project_id: `cf:${d.modId}`, dependency_type: 'required' })),
  };
}

/**
 * The mods installed from CurseForge among `sha1s` (by the launcher's manifest, the SHA1 on disk
 * matching CurseForge's) and the newest file of each for `gameVersion` and the loaders: a release
 * when there is one, else the newest beta or alpha. Files the author keeps on CurseForge's site
 * cannot be fetched by the launcher, so they do not count as a new version.
 */
export async function curseForgeMoveCheck(gameDir: string, sha1s: string[], gameVersion: string, loaders: string[]) {
  const current: Record<string, MoveVersion> = {};
  const target: Record<string, MoveVersion> = {};
  const projects: { id: string; title: string; icon_url?: string }[] = [];
  const wanted = new Set(sha1s);
  const tracked = (await readManifest(gameDir)).filter((m) => m.type === 'mod' && m.source === 'curseforge' && Number.isSafeInteger(Number(m.versionId)));
  if (!tracked.length || !wanted.size) return { current, target, projects };
  const [files, newest] = await Promise.all([
    bulk<CfFile>('/mods/files', 'fileIds', tracked.map((m) => Number(m.versionId))),
    newestFiles(tracked.map((m) => ({ id: Number(m.projectId), loaders })), gameVersion),
  ]);
  for (const f of files) {
    const sha1 = sha1Of(f);
    const entry = tracked.find((m) => m.versionId === String(f.id));
    if (!sha1 || !entry || !wanted.has(sha1) || current[sha1]) continue;
    current[sha1] = moveVersionOf(f);
    projects.push({ id: `cf:${f.modId}`, title: entry.title, ...(entry.iconUrl ? { icon_url: entry.iconUrl } : {}) });
    const found = newest.filter((c) => c.modId === f.modId && c.downloadUrl && sha1Of(c));
    const best = found.find((c) => c.releaseType === 1) ?? found[0];
    if (best) target[sha1] = moveVersionOf(best);
  }
  return { current, target, projects };
}

// ---------- modpacks (CurseForge .zip: manifest.json + overrides/) ----------

export interface CurseManifest {
  name: string;
  version: string;
  gameVersion: string;
  loader: ModpackInfo['loader'];
  loaderVersion: string;
  files: { projectID: number; fileID: number; required: boolean }[];
  overrides: string;
  /** The pack's own project, when the exporter wrote it. */
  projectID?: number;
  /** The memory the pack's authors recommend (MB), when they gave it. */
  recommendedRam?: number;
}

/** Reads a modpack's manifest.json; throws for anything that is not a CurseForge Minecraft modpack. */
export function parseCurseManifest(text: string): CurseManifest {
  let json: {
    manifestType?: string; name?: string; version?: string; overrides?: string; projectID?: unknown;
    minecraft?: { version?: string; modLoaders?: { id?: string; primary?: boolean }[]; recommendedRam?: unknown };
    files?: { projectID?: unknown; fileID?: unknown; required?: unknown }[];
  };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(t('To nie jest modpack CurseForge (.zip z manifest.json).'));
  }
  if (json?.manifestType !== 'minecraftModpack' || !json.minecraft?.version) throw new Error(t('To nie jest modpack CurseForge (.zip z manifest.json).'));
  const loaders = json.minecraft.modLoaders ?? [];
  const primary = loaders.find((l) => l.primary) ?? loaders[0];
  // modLoaders ids look like baseModLoader names of an instance: "forge-47.2.0", "fabric-0.15.7", "neoforge-20.4.190"
  const info = fromCurseForge({ baseModLoader: { name: primary?.id ?? '', minecraftVersion: json.minecraft.version } });
  const files = (json.files ?? [])
    .filter((f) => Number.isSafeInteger(f.projectID) && Number.isSafeInteger(f.fileID))
    .map((f) => ({ projectID: f.projectID as number, fileID: f.fileID as number, required: f.required !== false }));
  const overrides = typeof json.overrides === 'string' && json.overrides ? json.overrides.replace(/^\/+|\/+$/g, '') : 'overrides';
  const projectID = Number.isSafeInteger(json.projectID) && (json.projectID as number) > 0 ? json.projectID as number : undefined;
  // MB, as CurseForge's app writes it; anything odd is left out
  const ram = Number(json.minecraft.recommendedRam);
  const recommendedRam = Number.isFinite(ram) && ram >= 1024 && ram <= 65536 ? Math.round(ram) : undefined;
  return {
    name: json.name || 'Modpack', version: json.version ?? '', gameVersion: info.versionId, loader: info.loader, loaderVersion: info.loaderVersion, files, overrides,
    ...(projectID ? { projectID } : {}),
    ...(recommendedRam ? { recommendedRam } : {}),
  };
}

/** A project's picture on CurseForge's image host (the thumbnail, else the full logo), for the page and profile icons. */
export function logoOf(mod: Pick<CfMod, 'logo'>): string | undefined {
  const url = mod.logo?.thumbnailUrl || mod.logo?.url;
  return url && url.startsWith('https://media.forgecdn.net/') ? url : undefined;
}

/** The pack among search hits that is this zip: the same name, ignoring case, spaces and ™/® signs. */
export function packByName(hits: ProjectHit[], name: string): ProjectHit | undefined {
  const norm = (s: string) => s.toLowerCase().replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  const want = norm(name);
  return want ? hits.find((h) => norm(h.title) === want) : undefined;
}

/**
 * The logo of the modpack a CurseForge zip came from: by the manifest's projectID when it has
 * one (some exporters write it), else the search hit with exactly the pack's name.
 */
export async function curseForgePackIcon(manifest: Pick<CurseManifest, 'name' | 'projectID'>): Promise<string | undefined> {
  if (manifest.projectID) return logoOf(await getMod(manifest.projectID));
  const { hits } = await searchCurseForge({ query: manifest.name, type: 'modpack' });
  return packByName(hits, manifest.name)?.iconUrl;
}

/** Where a pack's file goes, by its project's class. */
function folderOf(classId: number | undefined): string {
  if (classId === CLASS.resourcepack) return FOLDERS.resourcepack;
  if (classId === CLASS.shader) return FOLDERS.shader;
  if (classId === DATAPACKS) return 'datapacks';
  return FOLDERS.mod;
}

/** Bulk lookups in chunks the server takes. */
async function bulk<T>(endpoint: '/mods' | '/mods/files', key: 'modIds' | 'fileIds', ids: number[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 500) out.push(...(await call<T[]>(endpoint, { [key]: ids.slice(i, i + 500) })));
  return out;
}

/** Projects by their ids, as search hits, in the order asked (for "Popularne wśród znajomych"). */
export async function curseForgeProjects(ids: string[]): Promise<ProjectHit[]> {
  const wanted = [...new Set(ids.filter((id) => /^\d{1,10}$/.test(id)))].slice(0, 100);
  if (!wanted.length) return [];
  const mods = await bulk<CfMod>('/mods', 'modIds', wanted.map(Number));
  return wanted.map((id) => mods.find((m) => String(m.id) === id)).filter((m): m is CfMod => !!m).map(toHit);
}

export type CurseModpackInfo = ModpackInfo & { manual: ManualFile[]; recommendedRam?: number };

export function readCursePack(zipFile: string): { zip: AdmZip; manifest: CurseManifest } {
  const zip = new AdmZip(zipFile);
  const entry = zip.getEntry('manifest.json');
  if (!entry) throw new Error(t('To nie jest modpack CurseForge (.zip z manifest.json).'));
  return { zip, manifest: parseCurseManifest(entry.getData().toString('utf8')) };
}

/** Whether a zip is a CurseForge modpack (as opposed to a Modrinth .mrpack). */
export function isCurseForgePack(zipFile: string): boolean {
  try {
    return !!new AdmZip(zipFile).getEntry('manifest.json');
  } catch {
    return false;
  }
}

/**
 * Installs a CurseForge modpack zip into `gameDir`: its files (checked by SHA1), then the
 * overrides. Files the authors keep on CurseForge are returned in `manual` (with the folder
 * to put them in); everything else is installed.
 */
export async function installCurseForgePack(zipFile: string, gameDir: string, onStage?: StageProgress, update?: { off: Set<string> }): Promise<CurseModpackInfo> {
  const { zip, manifest } = readCursePack(zipFile);
  const wanted = manifest.files.filter((f) => f.required);
  await fs.mkdir(gameDir, { recursive: true });

  onStage?.(t('Sprawdzanie plików modpacka'), 0, 1);
  const files = wanted.length ? await bulk<CfFile>('/mods/files', 'fileIds', wanted.map((f) => f.fileID)) : [];
  const mods = wanted.length ? await bulk<CfMod>('/mods', 'modIds', [...new Set(wanted.map((f) => f.projectID))]) : [];
  const tasks: DownloadTask[] = [];
  const manual: ManualFile[] = [];
  const placed: string[] = [];
  for (const want of wanted) {
    const file = files.find((f) => f.id === want.fileID);
    const mod = mods.find((m) => m.id === want.projectID) ?? { id: want.projectID, name: String(want.projectID), links: undefined, classId: undefined };
    if (!file) throw new Error(t('CurseForge nie zna pliku {0} z modpacka.', want.fileID));
    const folder = folderOf(mod.classId);
    const rel = path.join(folder, path.basename(file.fileName));
    const dest = await packTarget(gameDir, rel);
    placed.push(rel);
    if (!dest) continue;
    if (file.downloadUrl) tasks.push(taskOf(file, dest));
    else if (!(await fs.access(dest).then(() => true, () => false))) manual.push({ title: mod.name, fileName: path.basename(file.fileName), url: filePage(mod, file.id), folder, ...expected(file) });
  }
  await downloadAll(tasks, (d, n, s) => onStage?.(t('Pobieranie plików'), d, n, s), { verifyHash: true });

  const prefix = `${manifest.overrides}/`;
  const overrides = zip.getEntries().filter((e) => !e.isDirectory && e.entryName.startsWith(prefix));
  const bundled = new Map<string, PackFile>();
  const keeps = playerKeeps(gameDir);
  let copied = 0;
  for (const entry of overrides) {
    onStage?.(t('Kopiowanie konfiguracji'), copied++, overrides.length);
    const rel = entry.entryName.slice(prefix.length);
    if (update && await keeps(rel)) continue;
    const dest = await packTarget(gameDir, rel);
    if (!dest) continue;
    await fs.mkdir(path.dirname(dest), { recursive: true });
    const data = entry.getData();
    await fs.writeFile(dest, data);
    if (isBundled(rel)) bundled.set(rel, { path: rel, sha1: createHash('sha1').update(data).digest('hex') });
  }

  // remember what this pack version installed, so an update can remove files it no longer ships
  await fs.mkdir(path.join(gameDir, '.slashclient'), { recursive: true });
  await writePackSnapshot(gameDir, [...placed, ...bundled.values()]);
  if (update) await switchOffAgain(gameDir, [...placed, ...bundled.keys()], update.off);

  return {
    name: manifest.name, gameVersion: manifest.gameVersion, loader: manifest.loader, loaderVersion: manifest.loaderVersion, manual,
    ...(manifest.recommendedRam ? { recommendedRam: manifest.recommendedRam } : {}),
  };
}

/** Moves a CurseForge modpack profile to another version, like updateMrpack does for Modrinth. */
export async function updateCurseForgePack(zipFile: string, gameDir: string, onStage?: StageProgress): Promise<CurseModpackInfo> {
  const { zip, manifest } = readCursePack(zipFile);
  const wanted = manifest.files.filter((f) => f.required);
  const files = wanted.length ? await bulk<CfFile>('/mods/files', 'fileIds', wanted.map((f) => f.fileID)) : [];
  const keep = new Set(files.map((f) => path.basename(f.fileName)));
  const prefix = `${manifest.overrides}/`;
  for (const e of zip.getEntries()) if (e.entryName.startsWith(prefix) && isBundled(e.entryName.slice(prefix.length))) keep.add(path.basename(e.entryName));
  const later: string[] = [];
  const off = await dropOldPackFiles(gameDir, (rel) => keep.has(path.basename(rel)), later);
  const info = await installCurseForgePack(zipFile, gameDir, onStage, { off });
  await dropFiles(gameDir, later, (await readPackSnapshot(gameDir)).map((f) => (typeof f === 'string' ? f : f.path)));
  return info;
}

/** Downloads a modpack's zip (the given file, or the newest) to a temp file. */
export async function downloadCurseForgePack(projectId: string, onProgress?: ProgressFn, fileId?: string): Promise<{ file: string; version: VersionInfo; iconUrl?: string }> {
  onProgress?.(0, 1, { bytes: 0, totalBytes: 0, speed: 0 });
  const mod = await getMod(projectId);
  const file = fileId ? await getFile(projectId, fileId) : (await listFiles(projectId))[0];
  if (!file) throw new Error(t('Ten modpack nie ma plików do pobrania.'));
  if (!file.downloadUrl) throw new Error(t('Autor tego modpacka pozwala go pobrać tylko ze strony CurseForge: {0}', filePage(mod, file.id)));
  const dest = path.join(os.tmpdir(), `slashclient-cf-${file.id}.zip`);
  await downloadAll([taskOf(file, dest)], onProgress, { verifyHash: true });
  return { file: dest, version: toInfo(file, mod), iconUrl: logoOf(mod) };
}

/** The newest version of a CurseForge modpack, preferring full releases. */
export async function latestCurseForgePack(projectId: string): Promise<VersionInfo | undefined> {
  const mod = await getMod(projectId);
  const files = await listFiles(projectId);
  const best = files.find((f) => f.releaseType === 1) ?? files[0];
  return best && toInfo(best, mod);
}

// ---------- exporting a profile ----------

/**
 * Links of files installed from CurseForge (by the launcher's manifest), for a profile export.
 * A file counts only if the SHA1 on disk matches CurseForge's; files whose authors keep them on
 * the site come back in `manual`, so the export lists them instead of packing them.
 */
export async function curseForgeLinks(gameDir: string, sha1s: Set<string>): Promise<{ links: Map<string, string>; manual: Map<string, ManualFile> }> {
  const links = new Map<string, string>();
  const manual = new Map<string, ManualFile>();
  const tracked = (await readManifest(gameDir)).filter((m) => m.source === 'curseforge' && Number.isSafeInteger(Number(m.versionId)));
  if (!tracked.length) return { links, manual };
  const files = await bulk<CfFile>('/mods/files', 'fileIds', tracked.map((m) => Number(m.versionId)));
  const byHand = files.filter((f) => !f.downloadUrl && sha1s.has(sha1Of(f) ?? ''));
  const mods = byHand.length ? await bulk<CfMod>('/mods', 'modIds', [...new Set(byHand.map((f) => f.modId))]) : [];
  for (const f of files) {
    const sha1 = sha1Of(f);
    const entry = tracked.find((m) => m.versionId === String(f.id));
    if (!sha1 || !entry || !sha1s.has(sha1)) continue;
    if (f.downloadUrl?.startsWith('https://')) links.set(sha1, f.downloadUrl);
    else if (!f.downloadUrl) {
      const mod = mods.find((m) => m.id === f.modId) ?? { id: f.modId, name: entry.title };
      manual.set(sha1, { title: mod.name, fileName: path.basename(f.fileName), url: filePage(mod, f.id), folder: FOLDERS[entry.type], ...expected(f) });
    }
  }
  return { links, manual };
}
