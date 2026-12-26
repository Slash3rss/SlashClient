import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { installLoader, loaderVersions, pickLoaderVersion, runInstaller } from '../src/main/loaders';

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

describe('two profiles with the same Forge started together', () => {
  it('fetch and run one installer', async () => {
    const real = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (url: string | URL) => {
      asked.push(String(url));
      await new Promise((r) => setTimeout(r, 20));
      return new Response('', { status: 404 });
    }) as typeof fetch;
    try {
      const start = () => installLoader('neoforge', '21.1', '21.1.999', { gameDir: os.tmpdir(), onStage() {}, onLog() {} });
      assert.deepEqual((await Promise.allSettled([start(), start()])).map((r) => r.status), ['rejected', 'rejected']);
      assert.equal(asked.filter((u) => u.endsWith('.sha1')).length, 1);
      // one that failed is tried again
      await assert.rejects(start());
      assert.equal(asked.filter((u) => u.endsWith('.sha1')).length, 2);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('NeoForge versions of a game version', () => {
  it('are not the ones of its later patches', async () => {
    const real = globalThis.fetch;
    const versions = ['21.0.167', '21.1.200', '26.1.0.19-beta', '26.1.0.40', '26.1.1.15', '26.1.2.130', '26.3.0.119', '26.4.0.8-beta', '26.4.1.5'];
    globalThis.fetch = (async () => Response.json({ versions })) as typeof fetch;
    try {
      const list = async (game: string) => (await loaderVersions('neoforge', game)).map((v) => v.version);
      assert.deepEqual(await list('26.1'), ['26.1.0.40', '26.1.0.19-beta']);
      assert.deepEqual(await list('26.1.2'), ['26.1.2.130']);
      assert.deepEqual(await list('26.3'), ['26.3.0.119']);
      assert.deepEqual(await list('26.4'), ['26.4.0.8-beta']);
      assert.deepEqual(await list('1.21'), ['21.0.167']);
      assert.deepEqual(await list('1.21.1'), ['21.1.200']);
      // a profile saved with the wrong one starts its own game again; one that fits, or an older game's, is kept
      assert.equal(await pickLoaderVersion('neoforge', '26.1', '26.1.2.130'), '26.1.0.40');
      assert.equal(await pickLoaderVersion('neoforge', '26.1', '26.1.0.19-beta'), '26.1.0.19-beta');
      assert.equal(await pickLoaderVersion('neoforge', '1.20.1', '47.1.84'), '47.1.84');
    } finally {
      globalThis.fetch = real;
    }
  });
});
