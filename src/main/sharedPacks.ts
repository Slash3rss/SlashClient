import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { paths } from './paths';

/**
 * "Wspólny folder paczek zasobów": profiles with it on read their resource packs from one folder
 * instead of each from its own. The game is told where to look (--resourcePackDir), so no pack is
 * copied at every start. Which packs are on stays each profile's own (its options.txt).
 *
 * The shared root is laid out like a game folder (resourcepacks/ and the launcher's own list in
 * .slashclient/content.json), so the code working on a profile's packs only swaps the root.
 */
export const PACK_FOLDER = 'resourcepacks';
export const sharedPacksRoot = () => path.join(paths.root, 'shared', 'packs');

let sharing: (gameDir: string) => boolean = () => false;
let mixed: () => boolean = () => false;
/**
 * How to tell whether a game folder belongs to a profile with shared packs, and whether the profiles sharing
 * them play different game versions (main.ts knows the profiles).
 */
export function usePackSharing(fn: (gameDir: string) => boolean, versionsDiffer: () => boolean = () => false): void {
  sharing = fn;
  mixed = versionsDiffer;
}

/** A pack's older file stays beside the new one when another profile, on another game version, may still need it. */
export const keepsOldPacks = (gameDir: string) => sharing(gameDir) && mixed();

export const sharesPacks = (gameDir: string) => sharing(gameDir);

/** The folder a path of the game folder really sits in: the shared root for resource packs of a profile that shares them. */
export function rootOf(gameDir: string, rel: string): string {
  const top = path.normalize(rel).split(path.sep)[0];
  return top === PACK_FOLDER && sharing(gameDir) ? sharedPacksRoot() : gameDir;
}

/** Where a path of the game folder is on disk. */
export const inGame = (gameDir: string, rel: string) => path.join(rootOf(gameDir, rel), rel);

/** Moves a file or folder, also to another disk (the shared folder and a profile's own may be on different ones). */
export async function move(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await copyWhole(from, to);
    await fs.rm(from, { recursive: true, force: true });
  }
}

/** Copied aside first, so a copy cut short never looks like a finished pack (the game skips names it does not know as packs). */
async function copyWhole(from: string, to: string): Promise<void> {
  const temp = path.join(path.dirname(to), `.${randomBytes(4).toString('hex')}.copying`);
  try {
    await fs.cp(from, temp, { recursive: true });
    await fs.rename(temp, to);
  } catch (err) {
    await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

/** Copies cut short by closing the launcher, removed at its start (nothing is being copied then). */
export async function clearUnfinishedCopies(): Promise<void> {
  const folder = path.join(sharedPacksRoot(), PACK_FOLDER);
  for (const name of await fs.readdir(folder).catch(() => [] as string[])) {
    if (/^\.[0-9a-f]{8}\.copying$/.test(name)) await fs.rm(path.join(folder, name), { recursive: true, force: true }).catch(() => {});
  }
}

async function sha1(file: string): Promise<string> {
  const hash = createHash('sha1');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * Whether two packs hold the same: zips by their contents, unpacked folders by the names and sizes in them.
 * shortcut: a folder's file changed to one of the same size goes unnoticed; reading ten thousand files to
 * find it kept "Zapisz" waiting for minutes. Compare the contents if a wrong answer ever costs more than a hint.
 */
async function same(a: string, b: string, inFolder = false): Promise<boolean> {
  const [x, y] = await Promise.all([fs.stat(a), fs.stat(b)]);
  if (x.isDirectory() !== y.isDirectory()) return false;
  if (!x.isDirectory()) return x.size === y.size && (inFolder || (await sha1(a)) === (await sha1(b)));
  const [m, n] = (await Promise.all([fs.readdir(a), fs.readdir(b)])).map((l) => l.sort());
  if (m.join('\n') !== n.join('\n')) return false;
  for (const name of m) if (!(await same(path.join(a, name), path.join(b, name), true))) return false;
  return true;
}

const bare = (name: string) => name.replace(/\.disabled$/, '');
/** Windows and macOS take "Pack.zip" and "pack.zip" for one file, so the names are compared that way everywhere. */
const sameName = (name: string) => bare(name).toLowerCase();

/**
 * Sharing switched on: the profile's packs copied into the shared folder. Its own stay where they are,
 * so switching it off brings them back. A pack already there under the same name is never replaced:
 * `kept` names those that differ. `copied` names the ones added.
 */
export async function shareOwnPacks(gameDir: string): Promise<{ copied: string[]; kept: string[] }> {
  const own = path.join(gameDir, PACK_FOLDER);
  const shared = path.join(sharedPacksRoot(), PACK_FOLDER);
  await fs.mkdir(shared, { recursive: true });
  const there = new Map((await fs.readdir(shared)).map((name) => [sameName(name), name]));
  const copied: string[] = [];
  const kept: string[] = [];
  for (const name of await fs.readdir(own).catch(() => [] as string[])) {
    if (name.startsWith('.')) continue;
    const taken = there.get(sameName(name));
    if (taken === undefined) {
      await copyWhole(path.join(own, name), path.join(shared, name));
      there.set(sameName(name), name);
      copied.push(bare(name));
    } else if (!(await same(path.join(own, name), path.join(shared, taken)))) kept.push(bare(name));
  }
  return { copied, kept };
}
