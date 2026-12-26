import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import yazl from 'yazl';

/** What goes into a zip under `name`: a file on disk, bytes made here, or an empty folder. */
export type ZipItem = { name: string; file: string } | { name: string; data: Buffer } | { name: string };

/**
 * Writes a zip of `items` into `file`. Written under a name the backup list ignores and renamed only when
 * complete, so a failed zip never looks valid.
 */
export async function writeZip(file: string, items: ZipItem[]): Promise<void> {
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
    for (const item of items) {
      if ('data' in item) zip.addBuffer(item.data, item.name);
      else if (!('file' in item)) zip.addEmptyDirectory(item.name);
      else {
        // A running game swaps files like level.dat_old while saving: one gone since the listing is simply left out.
        const handle = await fs.open(item.file).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
        if (!handle) continue;
        stream = handle.createReadStream();
        // no fixed size: a running game may still be writing a region file, which must not fail the backup
        zip.addReadStream(stream, item.name);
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
