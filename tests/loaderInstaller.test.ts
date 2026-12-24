import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runInstaller } from '../src/main/loaders';

/** Node stands in for Java: the "installer" fails the first time with `says`, then works. */
async function run(says: string, otherJava?: () => Promise<string>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-installer-'));
  const log: string[] = [];
  const code = `const fs = require('fs'); if (fs.existsSync('second')) console.log('done'); else { fs.writeFileSync('second', ''); console.log(${JSON.stringify(says)}); process.exitCode = 1; }`;
  try {
    await runInstaller('Forge', process.execPath, ['-e', code], dir, (l) => log.push(l), otherJava);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  return log;
}

describe('Forge and NeoForge installer', () => {
  it('tries another Java when the files made with the first one are refused', async () => {
    let asked = 0;
    const log = await run('  Processor failed, invalid outputs:', async () => { asked++; return process.execPath; });
    assert.equal(asked, 1);
    assert.equal(log.at(-1), '[Forge] done');
  });

  it('fails at once for any other reason, or without another Java', async () => {
    await assert.rejects(run('no internet', async () => assert.fail('another Java would not help')), /Forge/);
    await assert.rejects(run('  Processor failed, invalid outputs:'), /Forge/);
  });
});
