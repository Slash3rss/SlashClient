import AdmZip from 'adm-zip';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, before, describe, it } from 'node:test';
import { DiscordPresence, presenceFromLog } from '../src/main/discord';
import { downloadAll } from '../src/main/download';
import { installMrpack, packSnapshot, readPackSnapshot, writePackSnapshot } from '../src/main/modrinth';
import { pingServer } from '../src/main/servers';
import { backupWorld, listWorlds, restoreBackup } from '../src/main/worlds';
import { setLang } from '../src/shared/i18n';
import { levelDat } from './helpers';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-test-'));
const sha1 = (b: Buffer) => createHash('sha1').update(b).digest('hex');

describe('downloadAll', () => {
  const body = Buffer.from('x'.repeat(50_000));
  let server: http.Server;
  let url = '';
  before(async () => {
    server = http.createServer((_req, res) => res.end(body));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/file`;
  });
  after(() => server.close());

  it('downloads, verifies SHA1 and reports bytes', async () => {
    const dir = await tmp();
    let last = { bytes: 0, totalBytes: 0 };
    await downloadAll([{ url, dest: path.join(dir, 'a.bin'), sha1: sha1(body), size: body.length }], (_d, _t, s) => (last = s));
    assert.deepEqual(await fs.readFile(path.join(dir, 'a.bin')), body);
    assert.equal(last.bytes, body.length);
    assert.equal(last.totalBytes, body.length);
  });

  it('rejects a file whose SHA1 does not match and leaves nothing behind', async () => {
    const dir = await tmp();
    await assert.rejects(downloadAll([{ url, dest: path.join(dir, 'b.bin'), sha1: '0'.repeat(40) }]), /SHA1/);
    assert.deepEqual(await fs.readdir(dir), []);
  });

  it('gives up a connection that stops sending, and does not try it again once another file has failed', async () => {
    const dir = await tmp();
    let asked = 0;
    const quiet = http.createServer((req, res) => {
      if (req.url === '/gone') return void res.writeHead(404).end();
      asked++;
      res.write('x'); // and nothing more
    });
    await new Promise<void>((r) => quiet.listen(0, '127.0.0.1', r));
    const at = `http://127.0.0.1:${(quiet.address() as net.AddressInfo).port}`;
    try {
      const hung = { url: `${at}/hung`, dest: path.join(dir, 'hung.jar') };
      await assert.rejects(downloadAll([hung], undefined, { stallMs: 100 }), /hung\.jar.*stanęło/);
      assert.equal(asked, 3);
      await assert.rejects(downloadAll([hung, { url: `${at}/gone`, dest: path.join(dir, 'gone.jar') }], undefined, { stallMs: 500 }), /gone\.jar/);
      assert.equal(asked, 4);
      assert.deepEqual(await fs.readdir(dir), []);
    } finally {
      quiet.closeAllConnections();
      quiet.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('writes nothing more once it has failed', async () => {
    const dir = await tmp();
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL) => {
      if (String(input).endsWith('/gone')) return new Response('', { status: 404 });
      await new Promise((r) => setTimeout(r, 20));
      return new Response('ok');
    }) as typeof fetch;
    try {
      const good = Array.from({ length: 60 }, (_, i) => ({ url: `https://files.test/${i}`, dest: path.join(dir, `${i}.jar`) }));
      await assert.rejects(downloadAll([{ url: 'https://files.test/gone', dest: path.join(dir, 'gone.jar') }, ...good], undefined, { concurrency: 4 }), /gone\.jar/);
      // the caller puts the old mods back now
      const left = (await fs.readdir(dir)).sort();
      assert.ok(left.length < 60 && !left.some((f) => f.endsWith('.part')));
      await new Promise((r) => setTimeout(r, 200));
      assert.deepEqual((await fs.readdir(dir)).sort(), left);
    } finally {
      globalThis.fetch = real;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('modpacks', () => {
  it('keeps the list of the pack\'s files whole, and reads a cut-short one as none', async () => {
    const dir = await tmp();
    await writePackSnapshot(dir, ['mods/a.jar', 'config/b.json']);
    assert.deepEqual(await readPackSnapshot(dir), ['mods/a.jar', 'config/b.json']);
    assert.deepEqual((await fs.readdir(path.dirname(packSnapshot(dir)))).filter((f) => f.endsWith('.tmp')), []);
    // the launcher killed mid-write (an older one wrote it in place): the next update still works
    await fs.writeFile(packSnapshot(dir), '["mods/a.ja');
    assert.deepEqual(await readPackSnapshot(dir), []);
    assert.deepEqual(await readPackSnapshot(path.join(dir, 'none')), []);
  });

  it('refuses files that would escape the game folder', async () => {
    const dir = await tmp();
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      name: 'Evil', dependencies: { minecraft: '26.3' },
      files: [{ path: '../../outside.txt', hashes: { sha1: '0'.repeat(40) }, downloads: ['https://example.invalid/x'], fileSize: 1 }],
    })));
    const pack = path.join(dir, 'evil.mrpack');
    zip.writeZip(pack);
    setLang('pl');
    await assert.rejects(installMrpack(pack, path.join(dir, 'game')), /Niebezpieczna ścieżka/);
  });
});

describe('worlds', () => {
  it('lists, backs up and restores a world without overwriting it', async () => {
    const dir = await tmp();
    const world = path.join(dir, 'saves', 'Test');
    await fs.mkdir(world, { recursive: true });
    await fs.writeFile(path.join(world, 'level.dat'), levelDat('Testowy', 0));
    await fs.writeFile(path.join(world, 'session.lock'), 'lock');
    const [info] = await listWorlds(dir);
    assert.equal(info.name, 'Testowy');
    const backup = await backupWorld(dir, 'Test');
    const restored = await restoreBackup(dir, path.basename(backup.file));
    assert.notEqual(restored, 'Test');
    assert.deepEqual(await fs.readFile(path.join(dir, 'saves', restored, 'level.dat')), await fs.readFile(path.join(world, 'level.dat')));
    // the lock file is left out of backups
    await assert.rejects(fs.access(path.join(dir, 'saves', restored, 'session.lock')));
  });

  it('keeps nested folders through a streamed backup and leaves no half-written files', async () => {
    const dir = await tmp();
    const world = path.join(dir, 'saves', 'Deep');
    await fs.mkdir(path.join(world, 'DIM-1', 'region'), { recursive: true });
    await fs.mkdir(path.join(world, 'empty'));
    await fs.writeFile(path.join(world, 'level.dat'), levelDat('Deep', 0));
    const region = Buffer.alloc(300_000, 7);
    await fs.writeFile(path.join(world, 'DIM-1', 'region', 'r.0.0.mca'), region);
    const backup = await backupWorld(dir, 'Deep');
    assert.deepEqual(await fs.readdir(path.join(dir, 'backups')), [path.basename(backup.file)]);
    const restored = await restoreBackup(dir, path.basename(backup.file));
    const copy = path.join(dir, 'saves', restored);
    assert.deepEqual(await fs.readFile(path.join(copy, 'DIM-1', 'region', 'r.0.0.mca')), region);
    assert.ok((await fs.stat(path.join(copy, 'empty'))).isDirectory());
    // the temporary unpack folder is gone
    assert.deepEqual(await fs.readdir(path.join(dir, 'backups')), [path.basename(backup.file)]);
    await assert.rejects(backupWorld(dir, '../Deep'), /Nieprawidłowa nazwa/);
  });

  it('skips a file the game removed during a backup and cleans up after a read error', async () => {
    const dir = await tmp();
    const world = path.join(dir, 'saves', 'Busy');
    await fs.mkdir(world, { recursive: true });
    await fs.writeFile(path.join(world, 'level.dat'), levelDat('Busy', 0));
    await fs.writeFile(path.join(world, 'level.dat_old'), 'old');
    const { readdir, open } = fs;
    try {
      // the game swaps level.dat_old right after the launcher listed the folder
      (fs as any).readdir = async (...a: any[]) => { const r = await (readdir as any)(...a); await fs.rm(path.join(world, 'level.dat_old')); return r; };
      const backup = await backupWorld(dir, 'Busy');
      (fs as any).readdir = readdir;
      const restored = await restoreBackup(dir, path.basename(backup.file));
      assert.deepEqual(await fs.readdir(path.join(dir, 'saves', restored)), ['level.dat']);
      // a file that cannot be read fails the backup instead of hanging, and leaves nothing behind
      (fs as any).open = async () => ({ createReadStream: () => new Readable({ read() { this.destroy(new Error('EIO')); } }) });
      await assert.rejects(backupWorld(dir, 'Busy'), /EIO/);
      assert.deepEqual(await fs.readdir(path.join(dir, 'backups')), [path.basename(backup.file)]);
    } finally {
      Object.assign(fs, { readdir, open });
    }
  });

  it('keeps both backups made in the same second', async () => {
    const dir = await tmp();
    const world = path.join(dir, 'saves', 'Twice');
    await fs.mkdir(world, { recursive: true });
    await fs.writeFile(path.join(world, 'level.dat'), levelDat('Twice', 0));
    await fs.writeFile(path.join(world, 'r.mca'), Buffer.alloc(500_000, 3));
    const [a, b] = await Promise.all([backupWorld(dir, 'Twice'), backupWorld(dir, 'Twice')]);
    assert.notEqual(a.file, b.file);
    assert.equal((await fs.readdir(path.join(dir, 'backups'))).length, 2);
    for (const backup of [a, b]) {
      const restored = await restoreBackup(dir, path.basename(backup.file));
      assert.deepEqual(await fs.readFile(path.join(dir, 'saves', restored, 'r.mca')), Buffer.alloc(500_000, 3));
    }
  });

  it('still restores backups made by older launchers', async () => {
    const dir = await tmp();
    const world = path.join(dir, 'old', 'Stary');
    await fs.mkdir(path.join(world, 'data'), { recursive: true });
    await fs.writeFile(path.join(world, 'level.dat'), levelDat('Stary', 0));
    await fs.writeFile(path.join(world, 'data', 'raids.dat'), 'raids');
    // the way the launcher wrote backups before streaming
    const zip = new AdmZip();
    await zip.addLocalFolderPromise(world, { zipPath: 'Stary' });
    await fs.mkdir(path.join(dir, 'backups'));
    zip.writeZip(path.join(dir, 'backups', 'Stary_2026-01-02-03-04-05.zip'));
    const restored = await restoreBackup(dir, 'Stary_2026-01-02-03-04-05.zip');
    assert.equal(restored, 'Stary (kopia 02.01 03.04)');
    assert.equal(await fs.readFile(path.join(dir, 'saves', restored, 'data', 'raids.dat'), 'utf8'), 'raids');
  });

  it('refuses a backup with a path escaping the world folder and creates no world', async () => {
    const dir = await tmp();
    await fs.mkdir(path.join(dir, 'backups'));
    // built by hand: zip libraries refuse to write such a path
    const name = Buffer.from('Evil/../../evil.txt');
    const data = Buffer.from('boom');
    const crc = (await import('node:zlib')).crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
    const cdOffset = local.length + name.length + data.length;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
    end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(cdOffset, 16);
    await fs.writeFile(path.join(dir, 'backups', 'Evil.zip'), Buffer.concat([local, name, data, central, name, end]));
    await assert.rejects(restoreBackup(dir, 'Evil.zip'));
    await assert.rejects(fs.access(path.join(dir, 'evil.txt')));
    await assert.rejects(fs.access(path.join(dir, 'saves', 'Evil (kopia)')));
    assert.deepEqual(await fs.readdir(path.join(dir, 'backups')), ['Evil.zip']);
  });
});

describe('server list ping', () => {
  it('reads status, MOTD colours and latency from a server', async () => {
    const varint = (v: number) => { const o = []; do { let b = v & 0x7f; v >>>= 7; if (v) b |= 0x80; o.push(b); } while (v); return Buffer.from(o); };
    const packet = (id: number, body: Buffer) => { const p = Buffer.concat([varint(id), body]); return Buffer.concat([varint(p.length), p]); };
    const status = JSON.stringify({ version: { name: '§a26.3', protocol: 775 }, players: { online: 7, max: 100 }, description: { text: '§bSky§fUP', extra: [{ text: '\nline two', color: 'gold' }] } });
    const server = net.createServer((c) => {
      let n = 0;
      c.on('data', (d: Buffer) => {
        n++;
        if (n === 1) c.write(packet(0, Buffer.concat([varint(Buffer.byteLength(status)), Buffer.from(status)])));
        else c.write(packet(1, d.subarray(d.length - 8)));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as net.AddressInfo).port;
    const res = await pingServer(`127.0.0.1:${port}`);
    server.close();
    assert.equal(res.version, '26.3');
    assert.equal(res.playersOnline, 7);
    assert.equal(res.motd[0].map((s) => s.text).join(''), 'SkyUP');
    assert.equal(res.motd[0][0].color, '#55FFFF');
    assert.equal(res.motd[1][0].color, '#FFAA00');
    assert.ok(res.latency >= 0);
  });
  it('ends as offline when the server hangs up or answers something else', { timeout: 10_000 }, async () => {
    const broken = Buffer.from('{oops');
    const answers: Record<string, (c: net.Socket) => void> = {
      'hangs up': (c) => c.end(),
      'a web server': (c) => c.end(`HTTP/1.1 400 Bad Request\r\n\r\n${'x'.repeat(300)}`),
      'broken JSON': (c) => c.write(Buffer.concat([Buffer.from([broken.length + 2, 0, broken.length]), broken])),
    };
    for (const [name, answer] of Object.entries(answers)) {
      const server = net.createServer((c) => {
        c.on('error', () => {});
        c.once('data', () => answer(c));
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      await assert.rejects(pingServer(`127.0.0.1:${(server.address() as net.AddressInfo).port}`), /Serwer nie odpowiada|Nieprawidłowa odpowiedź serwera/, name);
      server.close();
    }
  });
  it('gives up on an answer that never ends, sent slowly or as fast as it goes', { timeout: 10_000 }, async () => {
    // a packet said to be 256 MB long
    const start = Buffer.from([0x80, 0x80, 0x80, 0x80, 0x01]);
    let sent = 0;
    const answers: [RegExp, (c: net.Socket) => void][] = [
      [/Serwer nie odpowiada/, (c) => { const drip = setInterval(() => c.write('x'), 20); c.on('close', () => clearInterval(drip)); }],
      [/Nieprawidłowa odpowiedź serwera/, (c) => {
        const more = () => { while (!c.destroyed && c.write(Buffer.alloc(64 * 1024))) sent += 64 * 1024; };
        c.on('drain', more);
        more();
      }],
    ];
    for (const [error, answer] of answers) {
      const server = net.createServer((c) => {
        c.on('error', () => {});
        c.once('data', () => { c.write(start); answer(c); });
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      const at = Date.now();
      await assert.rejects(pingServer(`127.0.0.1:${(server.address() as net.AddressInfo).port}`, 400), error);
      assert.ok(Date.now() - at < 2000);
      server.close();
    }
    assert.ok(sent < 32 * 1024 * 1024, `${sent}`);
  });
});

describe('Discord presence', () => {
  it('reads the game state from log lines', () => {
    setLang('pl');
    assert.deepEqual(presenceFromLog('[x] Connecting to skyup.pl, 25565'), { state: 'Na serwerze skyup.pl' });
    assert.deepEqual(presenceFromLog('[x] Starting integrated minecraft server version 26.3'), { state: 'Gra jednoosobowa' });
    assert.equal(presenceFromLog('[x] something else'), undefined);
    assert.equal(presenceFromLog('[x] [CHAT] <X> Connecting to evil.pl, 25565'), undefined);
  });
  it('fails quietly when Discord is not running', async () => {
    await new DiscordPresence('1', ['/nonexistent/discord-ipc-0']).set({ details: 'x' });
  });
});
