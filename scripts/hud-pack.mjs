import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

/** Where each file's bytes (as compressed in the jar) lie: [start, length], from the jar's own list of files. */
function contents(jar) {
  const end = jar.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  const found = [];
  for (let at = jar.readUInt32LE(end + 16), n = jar.readUInt16LE(end + 10); n; n--) {
    const local = jar.readUInt32LE(at + 42);
    found.push([local + 30 + jar.readUInt16LE(local + 26) + jar.readUInt16LE(local + 28), jar.readUInt32LE(at + 20)]);
    at += 46 + jar.readUInt16LE(at + 28) + jar.readUInt16LE(at + 30) + jar.readUInt16LE(at + 32);
  }
  return found.sort((a, b) => a[0] - b[0]);
}

/**
 * The mod's jars are mostly the same pictures and sounds, once for each game version and loader. Here every
 * content lies once in parts.bin, and <jar's name>.pack has the rest of the jar with the places to put the
 * contents in, so the launcher gets the very same jar back (unpackHud in src/main/hud.ts).
 */
export function packHud(from, to) {
  const places = new Map(), parts = [];
  let size = 0;
  for (const f of readdirSync(from).filter((f) => /^slashclient-hud-.+\.jar$/.test(f)).sort()) {
    const jar = readFileSync(path.join(from, f));
    const rest = [], runs = [];
    let done = 0;
    for (const [start, length] of contents(jar)) {
      if (length < 64) continue; // shorter than the note about where it lies
      const part = jar.subarray(start, start + length), sha = createHash('sha256').update(part).digest('hex');
      if (!places.has(sha)) {
        places.set(sha, size);
        parts.push(part);
        size += length;
      }
      runs.push([start - done, places.get(sha), length]);
      rest.push(jar.subarray(done, start));
      done = start + length;
    }
    rest.push(jar.subarray(done));
    const head = JSON.stringify({ sha256: createHash('sha256').update(jar).digest('hex'), runs });
    writeFileSync(path.join(to, f.replace(/\.jar$/, '.pack')), deflateRawSync(Buffer.concat([Buffer.from(`${head}\n`), ...rest]), { level: 9 }));
  }
  writeFileSync(path.join(to, 'parts.bin'), Buffer.concat(parts));
}
