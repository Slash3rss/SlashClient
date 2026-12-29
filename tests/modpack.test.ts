import AdmZip from 'adm-zip';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { installMrpack, updateMrpack } from '../src/main/modrinth';

const files: Record<string, Buffer> = { 'a.jar': Buffer.from('mod A'), 'b.jar': Buffer.from('mod B'), 'c.jar': Buffer.from('mod C') };
const sha1 = (b: Buffer) => createHash('sha1').update(b).digest('hex');

describe('modpack update', () => {
  let server: http.Server;
  let base = '';
  before(async () => {
    server = http.createServer((req, res) => res.end(files[path.basename(req.url ?? '')] ?? ''));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  });
  after(() => server.close());

  async function pack(dir: string, name: string, mods: string[], config: string): Promise<string> {
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      name: 'Test Pack', dependencies: { minecraft: '26.3', 'fabric-loader': '0.19.5' },
      files: mods.map((m) => ({ path: `mods/${m}`, hashes: { sha1: sha1(files[m]) }, downloads: [`https://local.test/${m}`], fileSize: files[m].length })),
    })));
    zip.addFile('overrides/config/pack.txt', Buffer.from(config));
    zip.addFile('overrides/options.txt', Buffer.from(config));
    zip.addFile('overrides/saves/World/level.dat', Buffer.from(config));
    zip.addFile('overrides/saves/Spawn/level.dat', Buffer.from(config));
    const file = path.join(dir, name);
    zip.writeZip(file);
    return file;
  }

  it('removes mods the new version dropped, adds new ones and keeps the player\'s files', async () => {
    // route https://local.test/* to the local server
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((url: string | URL, init?: RequestInit) => realFetch(String(url).replace('https://local.test', base), init)) as typeof fetch;
    try {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-pack-'));
      const game = path.join(dir, 'game');
      const v1 = await pack(dir, 'v1.mrpack', ['a.jar', 'b.jar'], 'v1');
      const v2 = await pack(dir, 'v2.mrpack', ['a.jar', 'c.jar'], 'v2');

      await installMrpack(v1, game);
      assert.equal(await fs.readFile(path.join(game, 'options.txt'), 'utf8'), 'v1');
      await fs.writeFile(path.join(game, 'saves', 'World', 'level.dat'), 'world');
      await fs.writeFile(path.join(game, 'options.txt'), 'my keys');
      await fs.rm(path.join(game, 'saves', 'Spawn'), { recursive: true });

      const info = await updateMrpack(v2, game);
      assert.equal(info.loader, 'fabric');
      assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['a.jar', 'c.jar']);
      assert.equal(await fs.readFile(path.join(game, 'config', 'pack.txt'), 'utf8'), 'v2');
      assert.equal(await fs.readFile(path.join(game, 'saves', 'World', 'level.dat'), 'utf8'), 'world');
      assert.equal(await fs.readFile(path.join(game, 'options.txt'), 'utf8'), 'my keys');
      // a pack world the player doesn't have (deleted here) comes back fresh
      assert.equal(await fs.readFile(path.join(game, 'saves', 'Spawn', 'level.dat'), 'utf8'), 'v2');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('leaves the mods the player switched off switched off, also under a new file name', async () => {
    const jar = (id: string, version: string) => {
      const zip = new AdmZip();
      zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id, version })));
      return zip.toBuffer();
    };
    Object.assign(files, { 'same.jar': jar('same', '1'), 'map-1.jar': jar('map', '1'), 'map-2.jar': jar('map', '2') });
    const realFetch = globalThis.fetch;
    globalThis.fetch = ((url: string | URL, init?: RequestInit) => realFetch(String(url).replace('https://local.test', base), init)) as typeof fetch;
    try {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-pack-'));
      const game = path.join(dir, 'game');
      await installMrpack(await pack(dir, 'v1.mrpack', ['a.jar', 'same.jar', 'map-1.jar'], 'v1'), game);
      for (const m of ['same.jar', 'map-1.jar']) await fs.rename(path.join(game, 'mods', m), path.join(game, 'mods', `${m}.disabled`));
      files['same.jar'] = jar('same', '2');
      await updateMrpack(await pack(dir, 'v2.mrpack', ['a.jar', 'same.jar', 'map-2.jar'], 'v2'), game);
      assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['a.jar', 'map-2.jar.disabled', 'same.jar.disabled']);
      assert.deepEqual(await fs.readFile(path.join(game, 'mods', 'same.jar.disabled')), files['same.jar']);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('removes the old version of a mod the pack carries inside itself, not one the player put there', async () => {
    const jar = (id: string, version: string) => {
      const zip = new AdmZip();
      zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id, version })));
      return zip.toBuffer();
    };
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-pack-'));
    const game = path.join(dir, 'game');
    const mods = path.join(game, 'mods');
    const carrying = async (name: string, list: Record<string, Buffer>) => {
      const file = await pack(dir, name, [], name);
      const zip = new AdmZip(file);
      for (const [rel, data] of Object.entries(list)) zip.addFile(`overrides/${rel}`, data);
      zip.writeZip(file);
      return file;
    };
    await installMrpack(await carrying('v1.mrpack', {
      'mods/own-1.jar': jar('own', '1'), 'mods/off-1.jar': jar('off', '1'), 'mods/swapped.jar': jar('swapped', '1'), 'mods/same.jar': jar('same', '1'), 'config/dropped.txt': Buffer.from('v1'),
    }), game);
    await fs.rename(path.join(mods, 'off-1.jar'), path.join(mods, 'off-1.jar.disabled'));
    await fs.writeFile(path.join(mods, 'swapped.jar'), 'my build');
    await fs.writeFile(path.join(mods, 'mine.jar'), 'mine');
    await updateMrpack(await carrying('v2.mrpack', { 'mods/own-2.jar': jar('own', '2'), 'mods/off-2.jar': jar('off', '2'), 'mods/same.jar': jar('same', '2') }), game);
    assert.deepEqual((await fs.readdir(mods)).sort(), ['mine.jar', 'off-2.jar.disabled', 'own-2.jar', 'same.jar', 'swapped.jar']);
    assert.equal(await fs.readFile(path.join(mods, 'swapped.jar'), 'utf8'), 'my build');
    assert.equal(await fs.readFile(path.join(game, 'config', 'dropped.txt'), 'utf8'), 'v1');
    // installed by an older launcher, whose list has only the linked files: nothing is guessed
    await fs.writeFile(path.join(game, '.slashclient', 'modpack-files.json'), '[]');
    await updateMrpack(await carrying('v3.mrpack', {}), game);
    assert.ok((await fs.readdir(mods)).includes('own-2.jar'));
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('brings a new world whole, and drops old resource packs only once the new version is in place', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-pack-'));
    const game = path.join(dir, 'game');
    const carrying = async (name: string, list: string[], broken = false) => {
      const zip = new AdmZip();
      zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ name, dependencies: { minecraft: '26.3' },
        files: broken ? [{ path: 'mods/x.jar', hashes: { sha1: sha1(Buffer.from('x')) }, downloads: [], fileSize: 1 }] : [] })));
      for (const rel of list) zip.addFile(`overrides/${rel}`, Buffer.from(name));
      zip.writeZip(path.join(dir, name));
      return path.join(dir, name);
    };
    const packs = async () => (await fs.readdir(path.join(game, 'resourcepacks'))).sort();
    await installMrpack(await carrying('v1.mrpack', ['resourcepacks/old.zip', 'resourcepacks/Look.zip']), game);
    // a file that cannot be downloaded: the packs are as they were
    await assert.rejects(updateMrpack(await carrying('bad.mrpack', ['resourcepacks/new.zip'], true), game));
    assert.deepEqual(await packs(), ['Look.zip', 'old.zip']);
    await updateMrpack(await carrying('v2.mrpack', ['resourcepacks/look.zip', 'saves/Hub/level.dat', 'saves/Hub/region/r.0.0.mca', 'saves/Hub/icon.png']), game);
    assert.equal(await fs.readFile(path.join(game, 'resourcepacks', 'look.zip'), 'utf8'), 'v2.mrpack');
    assert.ok(!(await packs()).includes('old.zip'));
    assert.deepEqual((await fs.readdir(path.join(game, 'saves', 'Hub'))).sort(), ['icon.png', 'level.dat', 'region']);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('lets client-overrides win over overrides, whatever the order in the zip', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-pack-'));
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ name: 'Test Pack', dependencies: { minecraft: '26.3' }, files: [] })));
    zip.addFile('client-overrides/config/a.txt', Buffer.from('client'));
    zip.addFile('overrides/config/a.txt', Buffer.from('shared'));
    zip.writeZip(path.join(dir, 'p.mrpack'));
    await installMrpack(path.join(dir, 'p.mrpack'), path.join(dir, 'game'));
    assert.equal(await fs.readFile(path.join(dir, 'game', 'config', 'a.txt'), 'utf8'), 'client');
    await fs.rm(dir, { recursive: true, force: true });
  });
});
