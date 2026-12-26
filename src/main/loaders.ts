import AdmZip from 'adm-zip';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { downloadAll, fetchJson, httpMessage, netFetch, type ProgressFn } from './download';
import { installVersion, type StageFn } from './install';
import { oneInstallAt } from './java';
import { ensureVendorJava, javaMajorOf, resolveJava } from './javaVendors';
import { cachedJson } from './jsonCache';
import { paths } from './paths';
import { resolveVersion, type VersionJson } from './versions';
import { t } from '../shared/i18n';

export type Loader = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge';

export const LOADER_NAMES: Record<Loader, string> = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

const META: Record<'fabric' | 'quilt', string> = {
  fabric: 'https://meta.fabricmc.net/v2',
  quilt: 'https://meta.quiltmc.org/v3',
};

export interface LoaderVersion {
  version: string;
  stable: boolean;
}

/** How long the Play click trusts the kept list of Fabric/Quilt versions (jsonCache.ts). */
const LOADER_LIST_MS = 6 * 60 * 60_000;

/**
 * Loader versions available for a game version, newest first. `cached`: the Play click's newest-stable
 * pick may use the list kept on disk (and starts offline with it); the profile editor asks fresh.
 */
export async function loaderVersions(loader: Loader, gameVersion: string, cached = false): Promise<LoaderVersion[]> {
  if (loader === 'vanilla') return [];
  if (loader === 'forge') return forgeVersions(gameVersion, cached);
  if (loader === 'neoforge') return neoforgeVersions(gameVersion, cached);
  const url = `${META[loader]}/versions/loader/${encodeURIComponent(gameVersion)}`;
  type Row = { loader: { version: string; stable?: boolean } };
  const list = cached ? await cachedJson<Row[]>(url, `${loader}-loaders-${gameVersion}`, LOADER_LIST_MS) : await fetchJson<Row[]>(url);
  return list
    .map(({ loader: l }) => ({
      version: l.version,
      // Quilt's meta has no "stable" flag; treat pre-releases as unstable.
      stable: l.stable ?? !/-(beta|alpha|pre|rc)/.test(l.version),
    }))
    // Quilt's meta isn't sorted, so order newest first ourselves.
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** Compares "0.20.0-beta.9"-style versions; a release sorts above its pre-releases. */
export function compareVersions(a: string, b: string): number {
  const [coreA, preA = ''] = a.split('-', 2);
  const [coreB, preB = ''] = b.split('-', 2);
  const na = coreA.split('.').map(Number), nb = coreB.split('.').map(Number);
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const d = (na[i] ?? 0) - (nb[i] ?? 0);
    if (d) return d;
  }
  if (!preA || !preB) return preA ? -1 : preB ? 1 : 0;
  return preA.localeCompare(preB, 'en', { numeric: true });
}

/**
 * Makes sure the loader's version JSON (which inherits from the vanilla
 * version) is on disk and returns its version id, e.g. "fabric-loader-0.19.5-26.3".
 * An empty `loaderVersion` means the newest stable one.
 */
export interface InstallContext {
  gameDir: string;
  onStage: StageFn;
  onLog: (line: string) => void;
}

/** The loader version a profile starts with: its own, or the newest stable one when it has none set. */
export async function pickLoaderVersion(loader: Loader, gameVersion: string, loaderVersion: string): Promise<string> {
  // the list for 26.1 used to have the NeoForge of 26.1.2 too: a profile saved with one would start that other game
  const foreign = !!loaderVersion && loader === 'neoforge' && /^\d\d+\.\d+(\.\d+)?$/.test(gameVersion) && !loaderVersion.startsWith(neoforgePrefix(gameVersion));
  if (loaderVersion && !foreign) return loaderVersion;
  const all = await loaderVersions(loader, gameVersion, true).catch((err) => {
    if (foreign) return [];
    throw err;
  });
  // no list (offline): it starts as it did so far
  if (foreign && !all.length) return loaderVersion;
  if (!all.length) throw new Error(t('{0} nie wspiera jeszcze wersji {1}.', LOADER_NAMES[loader], gameVersion));
  return (all.find((v) => v.stable) ?? all[0]).version;
}

export async function installLoader(loader: Loader, gameVersion: string, loaderVersion: string, ctx: InstallContext): Promise<string> {
  if (loader === 'vanilla') return gameVersion;
  const version = await pickLoaderVersion(loader, gameVersion, loaderVersion);
  if (loader === 'forge' || loader === 'neoforge') return installForgeLike(loader, gameVersion, version, ctx);
  // this loader version's profile is already on disk, whole: nothing to ask or write (and it starts offline)
  const known = await installedLoaderProfile(loader, gameVersion, version);
  if (known) return known;
  const profile = await fetchJson<VersionJson>(
    `${META[loader]}/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(version)}/profile/json`,
  );
  await fs.mkdir(paths.versionDir(profile.id), { recursive: true });
  await fs.writeFile(paths.versionJson(profile.id), JSON.stringify(profile, null, 2));
  return profile.id;
}

/** The id Fabric's and Quilt's meta give a loader profile ("fabric-loader-0.19.5-26.3"). */
export const loaderProfileId = (loader: 'fabric' | 'quilt', gameVersion: string, version: string) => `${loader}-loader-${version}-${gameVersion}`;

/**
 * The profile written by an earlier Play click, when it is complete: the expected id, made for this game
 * version, with a main class and libraries. Anything else (missing, cut short, edited) is fetched again.
 */
export async function installedLoaderProfile(loader: 'fabric' | 'quilt', gameVersion: string, version: string, file = (id: string) => paths.versionJson(id)): Promise<string | undefined> {
  const id = loaderProfileId(loader, gameVersion, version);
  try {
    const json = JSON.parse(await fs.readFile(file(id), 'utf8')) as Partial<VersionJson>;
    const whole = json.id === id && json.inheritsFrom === gameVersion && typeof json.mainClass === 'string' && json.mainClass.length > 0
      && Array.isArray(json.libraries) && json.libraries.length > 0 && json.libraries.some((l) => typeof l?.name === 'string' && l.name.includes(`:${version}`));
    return whole ? id : undefined;
  } catch {
    return undefined;
  }
}

// ---------- Forge and NeoForge (installer-based) ----------

const FORGE_MAVEN = 'https://maven.minecraftforge.net/net/minecraftforge/forge';
const NEOFORGE_MAVEN = 'https://maven.neoforged.net/releases/net/neoforged/neoforge';

/** One of the lists from the internet: the kept copy for the Play click, fresh for the profile editor. */
const listFrom = <T>(url: string, name: string, cached: boolean) => (cached ? cachedJson<T>(url, name, LOADER_LIST_MS) : fetchJson<T>(url));

async function forgeVersions(gameVersion: string, cached: boolean): Promise<LoaderVersion[]> {
  const [meta, promos] = await Promise.all([
    listFrom<Record<string, string[]>>('https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json', 'forge-versions', cached),
    listFrom<{ promos: Record<string, string> }>('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json', 'forge-promotions', cached),
  ]);
  const recommended = promos.promos[`${gameVersion}-recommended`];
  return (meta[gameVersion] ?? [])
    .map((full) => full.slice(gameVersion.length + 1))
    .map((version) => ({ version, stable: recommended ? version === recommended || compareVersions(version, recommended) < 0 : true }))
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** What NeoForge's numbers start with for a game version: MC 1.21 → 21.0.x, 1.21.1 → 21.1.x, 26.1 → 26.1.0.x, 26.1.2 → 26.1.2.x. */
const neoforgePrefix = (gameVersion: string) => `${gameVersion.replace(/^1\./, '')}${gameVersion.split('.').length === 2 ? '.0' : ''}.`;

async function neoforgeVersions(gameVersion: string, cached: boolean): Promise<LoaderVersion[]> {
  const prefix = neoforgePrefix(gameVersion);
  const { versions } = await listFrom<{ versions: string[] }>('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge', 'neoforge-versions', cached);
  return versions
    .filter((v) => v.startsWith(prefix))
    .map((version) => ({ version, stable: !/beta|alpha/.test(version) }))
    .sort((a, b) => compareVersions(b.version, a.version));
}

function installerUrl(loader: 'forge' | 'neoforge', gameVersion: string, version: string): string {
  return loader === 'forge'
    ? `${FORGE_MAVEN}/${gameVersion}-${version}/forge-${gameVersion}-${version}-installer.jar`
    : `${NEOFORGE_MAVEN}/${version}/neoforge-${version}-installer.jar`;
}

/** The id the installers give their version ("1.20.1-forge-47.4.23", "neoforge-21.1.200"). */
export const forgeLikeId = (loader: 'forge' | 'neoforge', gameVersion: string, version: string) => (loader === 'forge' ? `${gameVersion}-forge-${version}` : `neoforge-${version}`);

/**
 * Written next to the version's JSON once the installer has finished. The JSON alone says nothing: the
 * installer writes it first and builds the patched game after, so one cut short would never be run again.
 */
const doneMarker = (versionId: string) => path.join(paths.versionDir(versionId), '.installed');

/** Whether the installer of this version ran to its end (its JSON still being there). */
export async function forgeLikeInstalled(versionId: string): Promise<boolean> {
  const there = (file: string) => fs.access(file).then(() => true, () => false);
  return (await there(doneMarker(versionId))) && (await there(paths.versionJson(versionId)));
}

/**
 * Runs an installer and logs what it says. It compares the files it makes with checksums, and on a Linux with zlib-ng
 * (PikaOS, Fedora) Mojang's Java packs them a little differently, so all of them are refused: `otherJava`,
 * which brings its own zlib, then has a go.
 */
export async function runInstaller(name: string, java: string, args: string[], cwd: string, onLog: (line: string) => void, otherJava?: () => Promise<string>): Promise<void> {
  let refused = false;
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = spawn(java, args, { cwd });
    for (const out of [child.stdout, child.stderr]) {
      createInterface({ input: out }).on('line', (l) => {
        if (l.includes('invalid outputs')) refused = true;
        if (l) onLog(`[${name}] ${l}`);
      });
    }
    child.on('error', reject);
    child.on('close', resolve);
  });
  if (code === 0) return;
  if (!refused || !otherJava) throw new Error(t('Instalator {0} zakończył się błędem (kod {1}). Szczegóły są w logu.', name, String(code)));
  onLog(`[${name}] ${t('Instalator nie przyjął plików zrobionych na Javie od Mojang. Próbuję na Javie Eclipse Temurin.')}`);
  return runInstaller(name, await otherJava(), args, cwd, onLog);
}

/**
 * Runs the official Forge/NeoForge installer headless into the launcher's
 * folder (it uses the same versions/ and libraries/ layout as Mojang's launcher)
 * and returns the version id it created. Already installed versions are reused.
 */
async function installForgeLike(loader: 'forge' | 'neoforge', gameVersion: string, version: string, ctx: InstallContext): Promise<string> {
  const name = LOADER_NAMES[loader];
  if (loader === 'forge' && compareVersions(gameVersion, '1.13') < 0 && /^1\./.test(gameVersion)) {
    throw new Error('Forge jest obsługiwany od Minecraft 1.13.');
  }
  // all there: nothing to download, so the game starts offline too
  const known = forgeLikeId(loader, gameVersion, version);
  if (await forgeLikeInstalled(known)) return known;
  // two profiles started together: one installer for both, two would write the same files at once
  return oneInstallAt(paths.versionDir(known), () => runForgeLike(loader, gameVersion, version, ctx));
}

async function runForgeLike(loader: 'forge' | 'neoforge', gameVersion: string, version: string, ctx: InstallContext): Promise<string> {
  const name = LOADER_NAMES[loader];
  // a fresh folder of its own and the checksum Maven keeps next to the installer: the jar runs as a program,
  // so a file left in the shared temp folder (or changed on the way) is never run
  const work = await fs.mkdtemp(path.join(os.tmpdir(), `slashclient-${loader}-`));
  const installer = path.join(work, 'installer.jar');
  let versionId: string;
  try {
    ctx.onStage(t('Pobieranie instalatora {0}', name), 0, 1);
    const url = installerUrl(loader, gameVersion, version);
    const sum = await netFetch(`${url}.sha1`);
    if (!sum.ok) throw new Error(httpMessage(sum.status, `${url}.sha1`));
    const sha1 = (await sum.text()).trim().slice(0, 40).toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha1)) throw new Error(t('Nieobsługiwany instalator {0} (brak sumy kontrolnej).', name));
    await downloadAll([{ url, dest: installer, sha1 }], undefined, { verifyHash: true });

    const profileEntry = new AdmZip(installer).getEntry('install_profile.json');
    if (!profileEntry) throw new Error(t('Nieobsługiwany instalator {0} (brak install_profile.json).', name));
    versionId = String(JSON.parse(profileEntry.getData().toString('utf8')).version);
    if (await forgeLikeInstalled(versionId)) return versionId; // under an id of its own

    // the installer needs the vanilla client and a launcher_profiles.json next to it
    await installVersion(gameVersion, ctx.gameDir, ctx.onStage);
    const game = await resolveVersion(gameVersion);
    const progress: ProgressFn = (d, n, s) => ctx.onStage('Java', d, n, s);
    const { java } = await resolveJava('mojang', game, progress, ctx.onLog);
    const profiles = path.join(paths.root, 'launcher_profiles.json');
    await fs.access(profiles).catch(() => fs.writeFile(profiles, JSON.stringify({ profiles: {} })));

    ctx.onStage(t('Instalowanie {0} {1} (to może potrwać kilka minut)', name, version), 0, 1);
    await runInstaller(name, java, ['-Djava.awt.headless=true', '-jar', installer, '--installClient', paths.root], work, ctx.onLog,
      process.platform === 'linux' ? async () => (await ensureVendorJava('temurin', javaMajorOf(game), progress)).java : undefined);
  } finally {
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
  }
  await fs.access(paths.versionJson(versionId)).catch(() => {
    throw new Error(t('Instalator {0} nie utworzył wersji {1}.', name, versionId));
  });
  await fs.writeFile(doneMarker(versionId), '');
  return versionId;
}
