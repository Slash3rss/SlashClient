import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { readNbt } from './nbt';
import { t } from '../shared/i18n';

export interface WorldInfo {
  folder: string;
  name: string;
  gameMode: string;
  hardcore: boolean;
  version?: string;
  lastPlayed: number;
  sizeBytes: number;
  icon?: string;
}

export interface Backup {
  file: string;
  world: string;
  createdAt: number;
  sizeBytes: number;
}

export interface Screenshot {
  file: string;
  name: string;
  createdAt: number;
  sizeBytes: number;
}

const GAME_MODES = ['Przetrwanie', 'Kreatywny', 'Przygoda', 'Obserwator'];

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, entry.name);
    total += entry.isDirectory() ? await dirSize(p) : (await fs.stat(p).catch(() => ({ size: 0 }))).size;
  }
  return total;
}

/** Only plain folder/file names, never paths, so nothing outside the instance is touched. */
function plainName(name: string): string {
  if (!name || name !== path.basename(name) || name.startsWith('.')) throw new Error('Nieprawidłowa nazwa');
  return name;
}

export async function listWorlds(gameDir: string): Promise<WorldInfo[]> {
  const saves = path.join(gameDir, 'saves');
  const out: WorldInfo[] = [];
  for (const entry of await fs.readdir(saves, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(saves, entry.name);
    const levelDat = path.join(dir, 'level.dat');
    try {
      const data = (readNbt(await fs.readFile(levelDat)).Data ?? {}) as Record<string, any>;
      const icon = path.join(dir, 'icon.png');
      out.push({
        folder: entry.name,
        name: String(data.LevelName ?? entry.name),
        gameMode: t(GAME_MODES[Number(data.GameType ?? 0)] ?? 'Przetrwanie'),
        hardcore: Boolean(data.hardcore),
        version: data.Version?.Name,
        lastPlayed: Number(data.LastPlayed ?? (await fs.stat(levelDat)).mtimeMs),
        sizeBytes: await dirSize(dir),
        icon: (await fs.access(icon).then(() => true, () => false)) ? icon : undefined,
      });
    } catch {
      // not a world (or unreadable level.dat): skip it
    }
  }
  return out.sort((a, b) => b.lastPlayed - a.lastPlayed);
}

export async function backupWorld(gameDir: string, folder: string): Promise<Backup> {
  const world = plainName(folder);
  const src = path.join(gameDir, 'saves', world);
  const dir = path.join(gameDir, 'backups');
  await fs.mkdir(dir, { recursive: true });
  // Two backups in the same second get the next free second instead of overwriting each other;
  // the name is reserved with an empty file so a backup running alongside cannot take it too.
  let file = '';
  for (let n = 0; !file; n++) {
    const stamp = new Date(Date.now() + n * 1000).toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const name = path.join(dir, `${world}_${stamp}.zip`);
    await fs.writeFile(name, '', { flag: 'wx' }).then(() => (file = name), (e) => { if (e.code !== 'EEXIST') throw e; });
  }
  try {
    await zipWorld(src, world, file);
  } catch (e) {
    await fs.rm(file, { force: true });
    throw e;
  }
  const { size } = await fs.stat(file);
  return { file, world, createdAt: Date.now(), sizeBytes: size };
}

/**
 * Zips a world folder with the folder named `world` at the zip's root (session.lock left out) into `file`.
 * Written under a name the backup list ignores and renamed only when complete, so a failed zip never looks valid.
 */
export async function zipWorld(src: string, world: string, file: string): Promise<void> {
  const part = `${file}.part`;
  // Streamed file by file (yazl switches to ZIP64 by itself), so worlds over 4 GB work without loading them into memory.
  const zip = new yazl.ZipFile();
  const out = zip.outputStream as Readable;
  // any zip error ends the output, so the pipeline below fails instead of hanging
  zip.on('error', (e: Error) => out.destroy(e));
  const written = pipeline(out, createWriteStream(part));
  written.catch(() => {}); // awaited below; this only keeps an early failure from counting as unhandled
  let stream: Readable | undefined;
  try {
    for (const entry of await fs.readdir(src, { recursive: true, withFileTypes: true })) {
      const rel = path.relative(src, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
      if (entry.isDirectory()) zip.addEmptyDirectory(`${world}/${rel}`);
      // session.lock is held open by a running game and isn't needed in a backup
      else if (entry.isFile() && entry.name !== 'session.lock') {
        // A running game swaps files like level.dat_old while saving: one gone since the listing is simply left out.
        const handle = await fs.open(path.join(entry.parentPath, entry.name)).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
        if (!handle) continue;
        stream = handle.createReadStream();
        // no fixed size: a running game may still be writing a region file, which must not fail the backup
        zip.addReadStream(stream, `${world}/${rel}`);
        // one file open at a time; a read error (or a failed zip) lands in the catch below
        await Promise.race([finished(stream), written]);
      }
    }
    zip.end();
    await written;
    await fs.rename(part, file);
  } catch (e) {
    stream?.destroy();
    out.destroy();
    await written.catch(() => {});
    await fs.rm(part, { force: true });
    throw e;
  }
}

export async function listBackups(gameDir: string): Promise<Backup[]> {
  const dir = path.join(gameDir, 'backups');
  const out: Backup[] = [];
  for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
    if (!name.endsWith('.zip')) continue;
    const file = path.join(dir, name);
    const st = await fs.stat(file);
    if (!st.size) continue;
    out.push({ file, world: name.replace(/_\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.zip$/, ''), createdAt: st.mtimeMs, sizeBytes: st.size });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

/** Restores a backup next to the original world (never overwrites) and returns the new folder name. */
export async function restoreBackup(gameDir: string, backupName: string): Promise<string> {
  const file = path.join(gameDir, 'backups', plainName(backupName));
  const saves = path.join(gameDir, 'saves');
  const stamp = backupName.match(/_(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})-\d{2}\.zip$/);
  const world = backupName.replace(/_\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.zip$/, '').replace(/\.zip$/, '');
  const base = stamp ? `${world} (kopia ${stamp[3]}.${stamp[2]} ${stamp[4]}.${stamp[5]})` : `${world} (kopia)`;
  let target = base;
  for (let i = 2; await fs.access(path.join(saves, target)).then(() => true, () => false); i++) target = `${base} ${i}`;
  // Unpacked into a hidden folder next to the backups first and moved into saves only when complete,
  // so a failed restore never leaves a half-copied world for the player to open.
  const tmp = await fs.mkdtemp(path.join(gameDir, 'backups', '.restore-'));
  try {
    await unzipTo(file, tmp);
    await fs.mkdir(saves, { recursive: true });
    await fs.rename(tmp, path.join(saves, target));
  } catch (e) {
    // a cleanup failure (e.g. a file still busy on Windows) must not hide why the restore failed
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  return target;
}

/** Streams a world backup into dest, one entry at a time (ZIP64 included), without its top-level folder. */
async function unzipTo(file: string, dest: string): Promise<void> {
  const zip = await new Promise<yauzl.ZipFile>((ok, fail) => yauzl.open(file, { lazyEntries: true }, (e, z) => (e ? fail(e) : ok(z))));
  try {
    await new Promise<void>((ok, fail) => {
      zip.on('error', fail);
      zip.on('end', ok);
      zip.on('entry', (entry: yauzl.Entry) => {
        // drop the top-level world folder from the zip path and refuse anything escaping dest
        const rel = entry.fileName.split('/').slice(1).join('/');
        const out = path.resolve(dest, rel);
        if (rel && !out.startsWith(dest + path.sep)) return fail(new Error(t('Niebezpieczna ścieżka w kopii zapasowej: {0}', entry.fileName)));
        if (!rel || entry.fileName.endsWith('/')) {
          if (rel) fs.mkdir(out, { recursive: true }).then(() => zip.readEntry(), fail);
          else zip.readEntry();
          return;
        }
        zip.openReadStream(entry, (e, stream) => {
          if (e) return fail(e);
          fs.mkdir(path.dirname(out), { recursive: true })
            .then(() => pipeline(stream, createWriteStream(out)))
            .then(() => zip.readEntry(), fail);
        });
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}

export async function deleteFile(gameDir: string, folder: 'backups' | 'screenshots' | 'clips', name: string): Promise<void> {
  await fs.rm(path.join(gameDir, folder, plainName(name)), { force: true });
}

/** Clips saved in the game (F8 with clips on), newest first. */
export async function listClips(gameDir: string): Promise<Screenshot[]> {
  const dir = path.join(gameDir, 'clips');
  const out: Screenshot[] = [];
  for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
    if (!/\.(avi|mp4|webm)$/i.test(name)) continue;
    const file = path.join(dir, name);
    const st = await fs.stat(file);
    out.push({ file, name, createdAt: st.mtimeMs, sizeBytes: st.size });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export async function listScreenshots(gameDir: string): Promise<Screenshot[]> {
  const dir = path.join(gameDir, 'screenshots');
  const out: Screenshot[] = [];
  for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
    if (!/\.(png|jpe?g)$/i.test(name)) continue;
    const file = path.join(dir, name);
    const st = await fs.stat(file);
    out.push({ file, name, createdAt: st.mtimeMs, sizeBytes: st.size });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}
