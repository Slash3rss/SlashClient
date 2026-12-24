import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { readModMeta, satisfies } from './modcheck';
import { cachedModFile } from './modrinth';
import { hudRuns, QUILT_AS_FABRIC, type HudVersions } from '../shared/hudLoaders';

/**
 * SlashClient HUD: our own mod (folder hud/), shipped inside the launcher as
 * dist/hud/slashclient-hud-<game version>.pack for Fabric and slashclient-hud-<neoforge|forge>-<game version>.pack
 * (what the jars have in common lies once in parts.bin; a whole .jar there works too).
 * It is not put into the player's mods/: the launcher keeps it (and Fabric API, when the profile has none)
 * in its own folder and hands both to Fabric at start with -Dfabric.addMods (Quilt: -Dloader.addMods).
 * NeoForge and Forge get it with the start command too (forgeModArgs), and need no Fabric API.
 * Vanilla profiles get a hidden Fabric Loader for it (see prepareProfileHud in main.ts).
 */

const OURS = /^slashclient-hud-.*\.jar$/;

const forgeLike = (loader: string): loader is 'neoforge' | 'forge' => loader === 'neoforge' || loader === 'forge';

/** Game versions the bundled HUD supports with each loader, from the files next to the launcher (a version starts with a digit). */
export async function hudVersions(dir: string): Promise<HudVersions> {
  const found: HudVersions = { fabric: [], neoforge: [], forge: [] };
  for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
    const m = /^slashclient-hud-(?:(neoforge|forge)-)?(\d.*)\.(?:jar|pack)$/.exec(f);
    if (m) found[(m[1] ?? 'fabric') as 'fabric' | 'neoforge' | 'forge'].push(m[2]);
  }
  // written by build.mjs; without it only the start itself notices an old loader (fitsForge)
  const oldest = await fs.readFile(path.join(dir, 'loaders.json'), 'utf8').then(JSON.parse).catch(() => undefined);
  return oldest ? { ...found, oldest } : found;
}

export interface HudOptions { enabled: boolean; loader: string; loaderVersion?: string; gameVersion: string }

/** The bundled jar for this profile (to be read with readHudJar), or undefined when the HUD should not run there. */
export async function hudJarFor(bundleDir: string, opts: HudOptions): Promise<string | undefined> {
  if (!opts.enabled || opts.loader === 'vanilla' || !hudRuns(opts.loader, opts.gameVersion, opts.loaderVersion ?? '', await hudVersions(bundleDir))) return undefined;
  return path.join(bundleDir, `slashclient-hud-${forgeLike(opts.loader) ? `${opts.loader}-` : ''}${opts.gameVersion}.jar`);
}

/** A bundled jar's content: the file itself, or the same bytes put together from its .pack and parts.bin (packHud in scripts/hud-pack.mjs). */
export async function readHudJar(file: string): Promise<Buffer> {
  const whole = await fs.readFile(file).catch(() => undefined);
  if (whole) return whole;
  const pack = inflateRawSync(await fs.readFile(file.replace(/\.jar$/, '.pack')));
  const parts = await fs.readFile(path.join(path.dirname(file), 'parts.bin'));
  const line = pack.indexOf('\n');
  const { sha256, runs } = JSON.parse(pack.toString('utf8', 0, line)) as { sha256: string; runs: [gap: number, at: number, length: number][] };
  const pieces: Buffer[] = [];
  let done = line + 1;
  for (const [gap, at, length] of runs) {
    pieces.push(pack.subarray(done, done + gap), parts.subarray(at, at + length));
    done += gap;
  }
  const jar = Buffer.concat([...pieces, pack.subarray(done)]);
  if (createHash('sha256').update(jar).digest('hex') !== sha256) throw new Error(`${path.basename(file)} is damaged`);
  return jar;
}

/**
 * Copies the HUD jar out of the launcher (inside app.asar Java could not read it) for a game to start with.
 * Each build gets its own file name (with a hash of its content) and is written next to it first, then
 * renamed: a game that is still running keeps reading its own jar. Overwriting it in place (as before) broke
 * a running game the moment it loaded a class it had not loaded yet ("ZipFile invalid LOC header"). With a
 * `loader` (NeoForge, Forge) it lies as in a Maven repository, <artifact>/<version>/<artifact>-<version>.jar:
 * older ones find it only so.
 */
export async function stageJar(source: string, cacheDir: string, loader = ''): Promise<string> {
  const fresh = await readHudJar(source);
  const base = path.basename(source, '.jar');
  const hash = createHash('sha256').update(fresh).digest('hex').slice(0, 12);
  const artifact = `slashclient-hud-${loader}`;
  // what is in `dir`: the jars themselves, or a folder for each build
  const dir = loader ? path.join(cacheDir, artifact) : cacheDir;
  const prefix = loader ? `${base.slice(artifact.length + 1)}-` : `${base}-`;
  const name = loader ? `${prefix}${hash}` : `${prefix}${hash}.jar`;
  const dest = loader ? path.join(dir, name, `${artifact}-${name}.jar`) : path.join(dir, name);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  if (!(await fs.stat(dest).catch(() => undefined))) {
    const tmp = `${dest}.${process.pid}.tmp`;
    await fs.writeFile(tmp, fresh);
    await fs.rename(tmp, dest);
  }
  // older builds of the same jar go after two days, when no game started with them is still running
  const old = Date.now() - 2 * 24 * 3_600_000;
  for (const f of await fs.readdir(dir).catch(() => [] as string[])) {
    const same = (!loader && f === `${base}.jar`) || (f.startsWith(prefix) && (loader ? /^[0-9a-f]{12}$/ : /^[0-9a-f]{12}\.jar$/).test(f.slice(prefix.length)));
    if (f === name || !same) continue;
    const file = path.join(dir, f);
    const stat = await fs.stat(file).catch(() => undefined);
    if (stat && stat.mtimeMs < old) await fs.rm(file, { force: true, recursive: true }).catch(() => {});
  }
  return dest;
}

/** Older launchers copied the HUD into mods/; with the injected one it would load twice. */
export async function removeOldHud(gameDir: string): Promise<void> {
  const mods = path.join(gameDir, 'mods');
  for (const f of await fs.readdir(mods).catch(() => [] as string[])) if (OURS.test(f)) await fs.rm(path.join(mods, f), { force: true });
}

/** Whether an enabled jar in mods/ provides Fabric API (then ours must not be added: Fabric refuses duplicates). */
export async function hasFabricApi(gameDir: string): Promise<boolean> {
  const mods = path.join(gameDir, 'mods');
  for (const f of await fs.readdir(mods).catch(() => [] as string[])) {
    if (!f.endsWith('.jar') || OURS.test(f)) continue;
    const meta = readModMeta(await fs.readFile(path.join(mods, f)), f);
    if (meta?.ids.includes('fabric-api')) return true;
  }
  return false;
}

/**
 * What the mod needs from the launcher: the SlashClient server, for the logo next to
 * other SlashClient players. Separate from the HUD settings, which the player edits.
 */
export async function writeLauncherInfo(gameDir: string, socialUrl: string, seasonal = true): Promise<void> {
  const dir = path.join(gameDir, 'config');
  await fs.mkdir(dir, { recursive: true });
  // the seasonal look switched off in the launcher's settings or by the admin: off in the game too
  await fs.writeFile(path.join(dir, 'slashclient-launcher.json'), JSON.stringify({ socialUrl, ...(seasonal ? {} : { seasonal: false }) }, null, 2));
}

/** Whether Quilt starts with this mod: a new Fabric API may ask for a newer Fabric Loader than Quilt passes for, and the game would stop at Quilt's error window. */
export function fitsQuilt(jar: Buffer): boolean {
  const loader = readModMeta(jar, '')?.depends.find((d) => d.id === 'fabricloader');
  return !loader || satisfies(QUILT_AS_FABRIC, loader) !== false;
}

/** Whether this NeoForge or Forge is one the mod was built for: another stops at its error window ("" or an unreadable range is taken as fine). */
export function fitsForge(jar: Buffer, loader: string, loaderVersion: string): boolean {
  const needs = readModMeta(jar, '')?.depends.find((d) => d.id === loader);
  return !needs || !loaderVersion || satisfies(loaderVersion, needs) !== false;
}

/** The argument that adds these jars to the game (none when the list is empty); Quilt has its own name for it, NeoForge and Forge have none (forgeModArgs). */
export function addModsArgs(jars: string[], loader = 'fabric'): string[] {
  return jars.length && !forgeLike(loader) ? [`-D${loader === 'quilt' ? 'loader' : 'fabric'}.addMods=${jars.join(path.delimiter)}`] : [];
}

/**
 * How NeoForge or Forge is handed our jar from outside mods/. The older ones (started through cpw.mods's
 * launcher: NeoForge to 1.21.8, Forge to 1.20.2) take Maven coordinates and the folder they start from;
 * the newer ones look for mods among the libraries on the class path. The jar must come from stageJar with a loader.
 */
export function forgeModArgs(jars: string[], mainClass: string): { classpath: string[]; gameArgs: string[] } {
  if (!jars.length || !mainClass.startsWith('cpw.mods.')) return { classpath: jars, gameArgs: [] };
  // <root>/<group>/<artifact>/<version>/<file>: the group is the launcher's hud folder
  const version = path.dirname(jars[0]), artifact = path.dirname(version), group = path.dirname(artifact);
  return { classpath: [], gameArgs: ['--fml.mods', [group, artifact, version].map((d) => path.basename(d)).join(':'), '--fml.mavenRoots', path.dirname(group)] };
}

/**
 * Everything before a game starts. Returns the jars to inject: the HUD and, when the
 * profile runs Fabric mods and has no Fabric API of its own, ours. Problems here never stop the game: without
 * Fabric API the HUD is left out, since Fabric would refuse to start with it.
 */
export async function prepareHud(
  bundleDir: string,
  gameDir: string,
  opts: HudOptions & { cacheDir: string; socialUrl?: string; ignoreProfileMods?: boolean; seasonal?: boolean },
  onStage?: () => void,
): Promise<string[]> {
  try {
    await removeOldHud(gameDir);
    const source = await hudJarFor(bundleDir, opts);
    if (!source) return [];
    const forge = forgeLike(opts.loader);
    if (forge && !fitsForge(await readHudJar(source), opts.loader, opts.loaderVersion ?? '')) throw new Error(`${path.basename(source)} was not built for ${opts.loader} ${opts.loaderVersion}`);
    const jars = [await stageJar(source, opts.cacheDir, forge ? opts.loader : '')];
    if (opts.socialUrl) await writeLauncherInfo(gameDir, opts.socialUrl, opts.seasonal !== false);
    if (forge) {
      // FML splits its lists at commas, so a data folder with one in its path would stop the game
      if (jars[0].includes(',')) throw new Error(`a comma in ${jars[0]}`);
      return jars;
    }
    if (opts.ignoreProfileMods || !(await hasFabricApi(gameDir))) {
      onStage?.();
      const api = await cachedModFile('fabric-api', opts.gameVersion, 'fabric', path.join(opts.cacheDir, 'fabric-api', opts.gameVersion));
      if (opts.loader === 'quilt' && !fitsQuilt(await fs.readFile(api))) throw new Error(`${path.basename(api)} needs a newer Fabric Loader than Quilt passes for`);
      jars.push(api);
    }
    return jars;
  } catch (err) {
    console.error('SlashClient HUD:', err);
    return [];
  }
}
