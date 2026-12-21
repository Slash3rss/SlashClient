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
/** How to tell whether a game folder belongs to a profile with shared packs (main.ts knows the profiles). */
export function usePackSharing(fn: (gameDir: string) => boolean): void {
  sharing = fn;
}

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

async function sha1(file: string): Promise<string> {
  const hash = createHash('sha1');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Whether two packs (files, or unpacked folders) hold the same. */
async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([fs.stat(a), fs.stat(b)]);
  if (x.isDirectory() !== y.isDirectory()) return false;
  if (!x.isDirectory()) return x.size === y.size && (await sha1(a)) === (await sha1(b));
  const [m, n] = (await Promise.all([fs.readdir(a), fs.readdir(b)])).map((l) => l.sort());
  if (m.join('\n') !== n.join('\n')) return false;
  for (const name of m) if (!(await same(path.join(a, name), path.join(b, name)))) return false;
  return true;
}

const bare = (name: string) => name.replace(/\.disabled$/, '');

/**
 * Sharing switched on: the profile's packs copied into the shared folder. Its own stay where they are,
 * so switching it off brings them back. A pack already there under the same name is never replaced:
 * `kept` names those that differ. `copied` names the ones added.
 */
export async function shareOwnPacks(gameDir: string): Promise<{ copied: string[]; kept: string[] }> {
  const own = path.join(gameDir, PACK_FOLDER);
  const shared = path.join(sharedPacksRoot(), PACK_FOLDER);
  await fs.mkdir(shared, { recursive: true });
  const there = new Map((await fs.readdir(shared)).map((name) => [bare(name), name]));
  const copied: string[] = [];
  const kept: string[] = [];
  for (const name of await fs.readdir(own).catch(() => [] as string[])) {
    if (name.startsWith('.')) continue;
    const taken = there.get(bare(name));
    if (taken === undefined) {
      await copyWhole(path.join(own, name), path.join(shared, name));
      copied.push(bare(name));
    } else if (!(await same(path.join(own, name), path.join(shared, taken)))) kept.push(bare(name));
  }
  return { copied, kept };
}
