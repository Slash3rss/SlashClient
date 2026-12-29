import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import zlib from 'node:zlib';

/**
 * Runs pieces of a module that starts a whole page or the launcher when loaded (app.ts, main.ts): each piece
 * goes from its first line (`starts`) to the line that closes it, and `scope` stands in for everything
 * around it (variables the code assigns are changed there). Answers what `names` are in it.
 */
export function runSource(file: string, starts: string[], scope: Record<string, unknown>, names: string[] = []): Record<string, (...args: any[]) => any> {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const code = starts.map((start) => {
    const from = lines.findIndex((l) => l.trimStart().startsWith(start));
    if (from < 0) throw new Error(`${file}: ${start}`);
    const indent = /^ */.exec(lines[from])![0];
    const to = lines.findIndex((l, i) => i > from && (l.startsWith(`${indent}}`)));
    return lines.slice(from, to + 1).join('\n').replace(/^export /, '');
  }).join('\n');
  return new Function('scope', `with (scope) { return (() => { ${stripTypeScriptTypes(code)}\n return { ${names.join(', ')} }; })(); }`)(scope);
}

/** Writes a tiny gzip-compressed level.dat by hand. */
export function levelDat(name: string, gameType: number): Buffer {
  const str = (s: string) => { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
  const tag = (type: number, name: string, payload: Buffer) => Buffer.concat([Buffer.from([type]), str(name), payload]);
  const int = (v: number) => { const b = Buffer.alloc(4); b.writeInt32BE(v); return b; };
  const long = (v: bigint) => { const b = Buffer.alloc(8); b.writeBigInt64BE(v); return b; };
  const data = Buffer.concat([tag(8, 'LevelName', str(name)), tag(3, 'GameType', int(gameType)), tag(4, 'LastPlayed', long(1792019201727n)), Buffer.from([0])]);
  return zlib.gzipSync(tag(10, '', Buffer.concat([tag(10, 'Data', data), Buffer.from([0])])));
}

