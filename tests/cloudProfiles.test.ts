import AdmZip from 'adm-zip';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  changedSince, cleanSkip, CLOUD_PARTS, cloudAction, cloudFiles, cloudErrorText, CloudLinks, installInto, newestChange, registerCloudProfiles, settingsHash, skipAfterUpdate, uploadCloud, validCloudId,
  type CloudLink, type CloudProfile,
} from '../src/main/cloudProfiles';
import { dropOldPackFiles, writePackSnapshot } from '../src/main/modrinth';
import { settingsOf, writeProfilePack } from '../src/main/profilePack';
import { newProfile } from '../src/main/store';
import { setLang } from '../src/shared/i18n';

const link = (revision: number): CloudLink => ({ cloudId: 'abcdefgh-1', revision, syncedAt: 1000, settingsHash: '', auto: true });
const remote = (revision: number): CloudProfile => ({ id: 'abcdefgh-1', name: 'P', gameVersion: '1.21.4', loader: 'fabric', device: 'PC', size: 1, revision, createdAt: 0, updatedAt: 0 });

describe('profiles on the account: what to do', () => {
  it('uploads, downloads, asks or does nothing', () => {
    // never synced, or the account lost its copy
    assert.equal(cloudAction(undefined, undefined, false), 'upload');
    assert.equal(cloudAction(link(2), undefined, false), 'upload');
    // the same revision on both sides
    assert.equal(cloudAction(link(2), remote(2), false), 'none');
    assert.equal(cloudAction(link(2), remote(2), true), 'upload');
    // another computer saved since: newer wins, unless both changed
    assert.equal(cloudAction(link(2), remote(3), false), 'download');
    assert.equal(cloudAction(link(2), remote(3), true), 'conflict');
    // the account's copy was made anew elsewhere
    assert.equal(cloudAction(link(5), remote(1), false), 'download');
    assert.equal(cloudAction(link(5), remote(1), true), 'conflict');
  });

  it('accepts only launcher-made ids and explains server errors', () => {
    assert.equal(validCloudId('0f8e2a4c-1111-4222-8333-944455556666'), true);
    assert.equal(validCloudId('../x'), false);
    setLang('pl');
    assert.match(cloudErrorText('cloud_quota', 409), /limit/);
    assert.match(cloudErrorText('rate_limited', 429), /Za szybko/);
    // the server's file storage full or down (storage backends)
    assert.match(cloudErrorText('storage_full', 507), /skończyło się miejsce/);
    assert.match(cloudErrorText('storage_unavailable', 503), /niedostępne/);
    setLang('en');
    assert.match(cloudErrorText('storage_full', 507), /out of space/);
    setLang('pl');
  });
});

describe('profiles on the account: local changes and links', () => {
  it('notices changed files and settings since the last sync', async () => {
    const game = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-cloud-'));
    await fs.mkdir(path.join(game, 'config'), { recursive: true });
    await fs.writeFile(path.join(game, 'config', 'slashclient-hud.json'), '{}');
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(path.join(game, 'config', 'slashclient-hud.json'), old, old);
    await fs.utimes(path.join(game, 'config'), old, old);
    // worlds and logs do not count
    await fs.mkdir(path.join(game, 'saves', 'World'), { recursive: true });
    await fs.writeFile(path.join(game, 'saves', 'World', 'level.dat'), 'x');
    assert.ok(Math.abs((await newestChange(game)) - old.getTime()) < 2000);

    const profile = newProfile({ name: 'Survival', versionId: '1.21.4', loader: 'fabric' });
    const synced: CloudLink = { cloudId: 'abcdefgh-1', revision: 1, syncedAt: Date.now() - 30_000, settingsHash: settingsHash(profile), auto: true };
    assert.equal(await changedSince(game, profile, synced), false);
    profile.memoryMb += 1024;
    assert.equal(await changedSince(game, profile, synced), true);
    profile.memoryMb -= 1024;
    await fs.writeFile(path.join(game, 'config', 'slashclient-hud.json'), '{"modules":{}}');
    assert.equal(await changedSince(game, profile, synced), true);
    await fs.rm(game, { recursive: true, force: true });
  });

  it('keeps links in a file and reads them back', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-links-'));
    const file = path.join(dir, 'cloud-profiles.json');
    const links = new CloudLinks(file);
    assert.equal(await links.get('p1'), undefined);
    await links.set('p1', link(3));
    await links.set('p2', link(1));
    await links.set('p2', undefined);
    const again = new CloudLinks(file);
    assert.deepEqual(await again.get('p1'), link(3));
    assert.deepEqual(Object.keys(await again.all()), ['p1']);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('saves links set at the same moment and keeps an unreadable file aside', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-links-'));
    const file = path.join(dir, 'cloud-profiles.json');
    const links = new CloudLinks(file);
    await Promise.all(['p1', 'p2', 'p3', 'p4'].map((id, i) => links.set(id, link(i))));
    assert.deepEqual(Object.keys(await new CloudLinks(file).all()).sort(), ['p1', 'p2', 'p3', 'p4']);
    assert.deepEqual(await fs.readdir(dir), ['cloud-profiles.json']);

    await fs.writeFile(file, '{ "p1": { broken');
    const broken = new CloudLinks(file);
    assert.deepEqual(await broken.all(), {});
    await broken.set('p5', link(1));
    const kept = (await fs.readdir(dir)).find((n) => n.startsWith('cloud-profiles.json.broken-'));
    assert.ok(kept);
    assert.equal(await fs.readFile(path.join(dir, kept), 'utf8'), '{ "p1": { broken');
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('replaces mods and configs with the account copy and takes its settings', async () => {
    const game = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-restore-'));
    for (const [rel, text] of [['mods/deleted-elsewhere.jar', 'x'], ['config/old.json', '{}'], ['saves/World/level.dat', 'w'], ['resourcepacks/mine.zip', 'r'], ['.slashclient/modpack-files.json', '["mods/pack.jar"]']]) {
      await fs.mkdir(path.dirname(path.join(game, rel)), { recursive: true });
      await fs.writeFile(path.join(game, rel), text);
    }
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'Survival', files: [], dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' } })));
    zip.addFile('overrides/config/slashclient-hud.json', Buffer.from('{"modules":{}}'));
    zip.addFile('overrides/mods/bundled.jar', Buffer.from('jar'));
    zip.addFile('overrides/saves/Other/level.dat', Buffer.from('never'));
    zip.addFile('slashclient.profile.json', Buffer.from(JSON.stringify({ name: 'Survival PC', memoryMb: 6144, loaderVersion: '', loader: 'fabric', icon: 'custom' })));
    const file = path.join(game, '..', `${path.basename(game)}.mrpack`);
    zip.writeZip(file);

    const profile = newProfile({ name: 'Old', versionId: '1.21.1', loader: 'vanilla' });
    await installInto(profile, game, file);
    const ls = async (rel: string) => (await fs.readdir(path.join(game, rel)).catch(() => [])).sort();
    assert.deepEqual(await ls('mods'), ['bundled.jar']);
    assert.deepEqual(await ls('config'), ['slashclient-hud.json']);
    assert.deepEqual(await ls('saves'), ['World']);
    assert.deepEqual(await ls('resourcepacks'), ['mine.zip']);
    // the modpack's own list of files is not swapped for the account's mods (an update would delete them)
    assert.equal(await fs.readFile(path.join(game, '.slashclient', 'modpack-files.json'), 'utf8'), '["mods/pack.jar"]');
    assert.equal(profile.versionId, '1.21.4');
    assert.equal(profile.loader, 'fabric');
    assert.equal(profile.name, 'Survival PC');
    assert.equal(profile.memoryMb, 6144);
    // the settings followed the newest loader; the custom icon was not in the pack
    assert.equal(profile.loaderVersion, '');
    assert.equal(profile.icon, '');
    await fs.rm(game, { recursive: true, force: true });
    await fs.rm(file, { force: true });
  });
});

describe('the modpack\'s mods in the account copy', () => {
  it('stay the modpack\'s in the version the other computer has', async () => {
    const jar = (id: string, version: string) => {
      const zip = new AdmZip();
      zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id, version })));
      return zip.toBuffer();
    };
    const sha1 = (data: Buffer | string) => createHash('sha1').update(data).digest('hex');
    const game = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-packmods-'));
    const mods = path.join(game, 'mods');
    await fs.mkdir(path.join(game, '.slashclient'), { recursive: true });
    await fs.mkdir(mods);
    const [linked, same, swapped] = [jar('linked', '1'), jar('same', '1'), jar('swapped', 'mine')];
    await fs.writeFile(path.join(mods, 'linked-1.jar'), linked);
    await fs.writeFile(path.join(mods, 'same.jar.disabled'), same);
    await fs.writeFile(path.join(mods, 'swapped.jar'), swapped);
    await writePackSnapshot(game, ['mods/linked-1.jar', { path: 'mods/same.jar', sha1: sha1(same) }, { path: 'mods/swapped.jar', sha1: sha1('the pack\'s') }, 'mods/gone.jar']);
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'P', files: [], dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' } })));
    for (const [name, data] of Object.entries({ 'linked-2.jar': jar('linked', '2'), 'same.jar': jar('same', '2'), 'swapped.jar': swapped, 'own.jar': jar('own', '1') })) zip.addFile(`overrides/mods/${name}`, data);
    const file = path.join(game, 'copy.mrpack');
    zip.writeZip(file);
    await installInto(newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric' }), game, file);
    // the modpack's next version: its old mods go, the player's own ones stay
    await dropOldPackFiles(game, () => false);
    assert.deepEqual((await fs.readdir(mods)).sort(), ['own.jar', 'swapped.jar']);
    await fs.rm(game, { recursive: true, force: true });
  });
});

describe('what the copy leaves alone', () => {
  const put = async (game: string, files: Record<string, string>) => {
    for (const [rel, text] of Object.entries(files)) {
      await fs.mkdir(path.dirname(path.join(game, rel)), { recursive: true });
      await fs.writeFile(path.join(game, rel), text);
    }
  };

  it('is not packed, and its changes do not count as changes to send', async () => {
    const game = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-skip-'));
    await put(game, { 'resourcepacks/Big/a.png': 'aaaa', 'resourcepacks/ok.zip': 'z', 'mods/own.jar': 'm', 'config/a.json': '{}', 'options.txt': 'o' });
    const skip = ['mods', 'resourcepacks/Big', 'options.txt', 'config/gone.json'];
    const out = path.join(game, 'out.mrpack');
    const profile = newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric' });
    await writeProfilePack({
      gameDir: game, out, name: 'P', gameVersion: '1.21.4', loader: 'fabric', loaderVersion: '0.16.9', parts: CLOUD_PARTS, skip,
      settings: { ...settingsOf(profile), cloudSkip: skip }, resolve: async () => ({ links: new Map(), manual: new Map() }),
    });
    const names = new AdmZip(out).getEntries().map((e) => e.entryName).filter((n) => n.startsWith('overrides/')).sort();
    assert.deepEqual(names, ['overrides/config/a.json', 'overrides/resourcepacks/ok.zip']);

    const files = await cloudFiles(game, skip);
    assert.equal(files.find((f) => f.rel === 'resourcepacks/Big')?.bytes, 4);
    assert.deepEqual(files.filter((f) => f.missing).map((f) => f.rel), ['config/gone.json']);

    const old = new Date(Date.now() - 60_000);
    for (const rel of ['resourcepacks/Big', 'resourcepacks/ok.zip', 'resourcepacks', 'config/a.json', 'config']) await fs.utimes(path.join(game, rel), old, old);
    profile.cloudSkip = skip;
    const synced: CloudLink = { cloudId: 'abcdefgh-1', revision: 1, syncedAt: Date.now() - 30_000, settingsHash: settingsHash(profile), auto: true };
    await fs.writeFile(path.join(game, 'resourcepacks', 'Big', 'a.png'), 'changed');
    await fs.writeFile(path.join(game, 'mods', 'own.jar'), 'changed');
    assert.equal(await changedSince(game, profile, synced), false);
    // a different choice changes the copy
    profile.cloudSkip = ['mods'];
    assert.equal(await changedSince(game, profile, synced), true);
    await fs.rm(game, { recursive: true, force: true });
  });

  it('follows a mod to its new file name', () => {
    const entry = (filename: string, projectId: string, source?: 'curseforge') => ({ type: 'mod' as const, filename, projectId, versionId: '1', versionNumber: '1', title: projectId, ...(source ? { source } : {}) });
    const skip = ['config/a.json', 'mods/big-0.5.jar', 'mods/other.jar'];
    const before = [entry('big-0.5.jar', 'big'), entry('other.jar', 'other')];
    assert.deepEqual(skipAfterUpdate(skip, before, [entry('big-0.6.jar', 'big'), entry('other.jar', 'other')]), ['config/a.json', 'mods/big-0.6.jar', 'mods/other.jar']);
    // an old file kept next to the new one: both
    assert.deepEqual(skipAfterUpdate(skip, before, [...before, entry('big-0.6.jar', 'big')]), ['config/a.json', 'mods/big-0.5.jar', 'mods/big-0.6.jar', 'mods/other.jar']);
    // removed, or another site's project of the same number: nothing to hand over to
    assert.deepEqual(skipAfterUpdate(skip, before, [entry('x.jar', 'big', 'curseforge')]), skip);
  });

  it('stays when the account copy is downloaded, also what the other computer chose', async () => {
    const game = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-skipdl-'));
    await put(game, { 'mods/mine.jar': 'mine', 'mods/off.jar.disabled': 'off', 'mods/old.jar': 'old', 'config/keep/a.json': 'local', 'config/old.json': 'old' });
    const pack = (settings: object) => {
      const zip = new AdmZip();
      zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'P', files: [], dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' } })));
      zip.addFile('overrides/mods/new.jar', Buffer.from('new'));
      // an older copy may still hold what is left alone now
      zip.addFile('overrides/config/keep/a.json', Buffer.from('account'));
      zip.addFile('slashclient.profile.json', Buffer.from(JSON.stringify({ name: 'P', ...settings })));
      const file = path.join(game, 'copy.mrpack');
      zip.writeZip(file);
      return file;
    };
    const profile = newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric', cloudSkip: ['mods/mine.jar', 'config/keep'] });
    await installInto(profile, game, pack({ cloudSkip: ['mods/off.jar'] }));
    assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['mine.jar', 'new.jar', 'off.jar.disabled']);
    assert.deepEqual(await fs.readdir(path.join(game, 'config')), ['keep']);
    assert.equal(await fs.readFile(path.join(game, 'config', 'keep', 'a.json'), 'utf8'), 'local');
    // mine.jar stayed and the account has no such file: it is not sent there next time either
    assert.deepEqual(profile.cloudSkip, ['mods/mine.jar', 'mods/off.jar']);
    // a copy made by an older launcher does not clear the choice
    await installInto(profile, game, pack({}));
    // mine.jar stayed and the account has no such file: it is not sent there next time either
    assert.deepEqual(profile.cloudSkip, ['mods/mine.jar', 'mods/off.jar']);
    await fs.rm(game, { recursive: true, force: true });
  });

  it('keeps only names of things a copy carries', () => {
    assert.deepEqual(cleanSkip(['mods', 'mods', 'config/a', 'saves/World', '../x', 'mods/../../x', 'mods\\x', 5, 'options.txt']), ['config/a', 'mods', 'options.txt']);
    assert.deepEqual(cleanSkip('mods'), []);
  });
});

describe('uploading to the account', () => {
  it('follows the limit set on the server and names the biggest files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-cloudup-'));
    const file = path.join(dir, 'p.mrpack');
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from('{}'));
    // one folder in many files counts as one thing
    zip.addFile('overrides/resourcepacks/Big/a.png', randomBytes(700 * 1024));
    zip.addFile('overrides/resourcepacks/Big/deep/b.png', randomBytes(700 * 1024));
    zip.addFile('overrides/mods/own.jar', randomBytes(900 * 1024));
    zip.writeZip(file);

    let limits: { maxBytes: number } | undefined;
    let answer = 200;
    let sent = 0;
    const server = http.createServer((req, res) => {
      if (req.method === 'GET') return void res.end(JSON.stringify({ profiles: [], limits }));
      sent++;
      req.resume().on('end', () => res.writeHead(answer).end(answer === 200 ? JSON.stringify({ profile: remote(1) }) : 'too large'));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const upload = () => uploadCloud({
      server: `http://127.0.0.1:${(server.address() as { port: number }).port}`, token: 't', id: 'abcdefgh-1', file, name: 'P', gameVersion: '1.21.4', loader: 'fabric', base: 0,
    });
    try {
      limits = { maxBytes: 1024 * 1024 };
      await assert.rejects(upload(), /ma 2\.2 MB, a limit to 1 MB\. Najwięcej zajmują: resourcepacks\/Big \(1\.4 MB\), mods\/own\.jar \(0\.9 MB\)\. Możesz je pominąć/);
      assert.equal(sent, 0);
      // raised in the panel: the same launcher sends it
      limits = { maxBytes: 3 * 1024 * 1024 };
      assert.equal((await upload()).revision, 1);
      // a server that does not tell its limit decides by itself, and so does a proxy in front of it
      limits = undefined;
      answer = 413;
      await assert.rejects(upload(), /na koncie\. Najwięcej zajmują: resourcepacks\/Big/);
      assert.equal(sent, 2);
    } finally {
      server.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('downloading the account copy', () => {
  it('runs while nothing plays, and a download that fails halfway brings the old mods back', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-clouddl-'));
    const game = path.join(dir, 'game');
    await fs.mkdir(path.join(game, 'mods'), { recursive: true });
    await fs.writeFile(path.join(game, 'mods', 'mine.jar'), 'mine');
    const pack = () => zip.toBuffer();
    const server = http.createServer((req, res) => (req.url === '/v1/me' ? res.end('{"id":"a"}') : req.url?.endsWith('.jar') ? res.writeHead(404).end() : res.writeHead(200, { 'x-cloud-revision': '2' }).end(pack())));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    // the account's copy names a mod whose download fails (404)
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      formatVersion: 1, game: 'minecraft', name: 'P', dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' },
      files: [{ path: 'mods/gone.jar', hashes: { sha1: '0'.repeat(40), sha512: '0'.repeat(128) }, downloads: [`http://127.0.0.1:${port}/gone.jar`], fileSize: 4 }],
    })));
    await new CloudLinks(path.join(dir, 'links.json')).set('p1', link(1));

    const profile = newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric' });
    profile.id = 'p1';
    const held = new Set<string>();
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerCloudProfiles({
      handle: (channel, fn) => void handlers.set(channel, fn as (...args: unknown[]) => unknown),
      profiles: () => [profile], gameDir: () => game,
      running: (id) => held.has(id), // like the launcher: a held profile counts as busy
      hold: (id, on) => void (on ? held.add(id) : held.delete(id)),
      persist: async () => {}, startTask: () => ({ progress: () => {}, finish: () => {} }) as never,
      session: () => ({ server: `http://127.0.0.1:${port}`, token: 't' }), signedIn: () => true,
      pack: async () => ({ gameVersion: '1.21.4' }),
      snapshot: async () => {
        await fs.cp(path.join(game, 'mods'), path.join(dir, 'snap'), { recursive: true });
        return { id: 's1' };
      },
      restore: async () => {
        await fs.rm(path.join(game, 'mods'), { recursive: true, force: true });
        await fs.cp(path.join(dir, 'snap'), path.join(game, 'mods'), { recursive: true });
      },
      defaults: () => ({}), add: () => {}, linksFile: path.join(dir, 'links.json'), tempDir: path.join(dir, 'tmp'),
    });
    try {
      await assert.rejects(handlers.get('cloud:download')!('p1') as Promise<void>, /migawki|snapshot/);
      assert.deepEqual(await fs.readdir(path.join(game, 'mods')), ['mine.jar']);
      assert.equal(held.size, 0);
    } finally {
      server.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('what the player changes during an upload stays: automatic sync off, the skip list as newer, a removed link', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-cloudup-'));
    await fs.mkdir(path.join(dir, 'game'));
    let during: () => unknown = () => {};
    const server = http.createServer(async (req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/v1/me') return void res.end('{"id":"a"}');
      if (req.method !== 'PUT') return void res.end(JSON.stringify({ profiles: [], limits: { maxBytes: 1e9 } }));
      for await (const _ of req);
      await during();
      res.end(JSON.stringify({ profile: { revision: 2 } }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const linksFile = path.join(dir, 'links.json');
    await new CloudLinks(linksFile).set('p1', link(1));
    const profile = newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric' });
    profile.id = 'p1';
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerCloudProfiles({
      handle: (channel, fn) => void handlers.set(channel, fn as (...args: unknown[]) => unknown),
      profiles: () => [profile], gameDir: () => path.join(dir, 'game'), running: () => false,
      persist: async () => {}, startTask: () => ({ progress: () => {}, finish: () => {} }) as never,
      session: () => ({ server: `http://127.0.0.1:${port}`, token: 't' }), signedIn: () => true,
      pack: async (_p, out) => { await fs.writeFile(out, 'x'); return { gameVersion: '1.21.4' }; }, snapshot: async () => ({ id: 's' }), restore: async () => {},
      defaults: () => ({}), add: () => {}, linksFile, tempDir: path.join(dir, 'tmp'),
    });
    const saved = async () => (await new CloudLinks(linksFile).all()).p1 as CloudLink | undefined;
    try {
      during = async () => {
        await handlers.get('cloud:setAuto')!('p1', false);
        await handlers.get('cloud:setSkip')!('p1', ['mods/big.jar']);
      };
      await handlers.get('cloud:upload')!('p1');
      const after = (await saved())!;
      assert.deepEqual([after.revision, after.auto], [2, false]);
      assert.equal(await changedSince(path.join(dir, 'game'), profile, after), true);
      during = () => handlers.get('cloud:delete')!(after.cloudId);
      await handlers.get('cloud:upload')!('p1');
      assert.equal(await saved(), undefined);
      // the first upload of a profile still makes its link
      during = () => {};
      await handlers.get('cloud:upload')!('p1');
      const first = (await saved())!;
      assert.equal(first.revision, 2);
      assert.equal(await changedSince(path.join(dir, 'game'), profile, first), false);
    } finally {
      server.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('automatic sync turned off during a download stays off', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-clouddl-'));
    await fs.mkdir(path.join(dir, 'game'));
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'P', dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' }, files: [] })));
    const server = http.createServer((req, res) => (req.url === '/v1/me' ? res.end('{"id":"a"}') : res.writeHead(200, { 'x-cloud-revision': '2' }).end(zip.toBuffer())));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const linksFile = path.join(dir, 'links.json');
    await new CloudLinks(linksFile).set('p1', link(1));
    const profile = newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric' });
    profile.id = 'p1';
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerCloudProfiles({
      handle: (channel, fn) => void handlers.set(channel, fn as (...args: unknown[]) => unknown),
      profiles: () => [profile], gameDir: () => path.join(dir, 'game'), running: () => false,
      persist: async () => {}, startTask: () => ({ progress: () => {}, finish: () => {} }) as never,
      session: () => ({ server: `http://127.0.0.1:${port}`, token: 't' }), signedIn: () => true,
      pack: async () => ({ gameVersion: '1.21.4' }),
      snapshot: async () => { await handlers.get('cloud:setAuto')!('p1', false); return { id: 's' }; }, restore: async () => {},
      defaults: () => ({}), add: () => {}, linksFile, tempDir: path.join(dir, 'tmp'),
    });
    try {
      await handlers.get('cloud:download')!('p1');
      const after = (await new CloudLinks(linksFile).get('p1'))!;
      assert.deepEqual([after.revision, after.auto], [2, false]);
    } finally {
      server.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('a profile taken from the account that fails to install leaves no half folder behind', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-cloudnew-'));
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
      formatVersion: 1, game: 'minecraft', name: 'P', dependencies: { minecraft: '1.21.4', 'fabric-loader': '0.16.9' },
      files: [{ path: 'mods/gone.jar', hashes: { sha1: '0'.repeat(40), sha512: '0'.repeat(128) }, downloads: ['http://127.0.0.1:1/gone.jar'], fileSize: 4 }],
    })));
    zip.addFile('overrides/config/x.txt', Buffer.from('x'));
    const server = http.createServer((req, res) => (req.url === '/v1/me' ? res.end('{"id":"a"}') : res.writeHead(200, { 'x-cloud-revision': '1' }).end(zip.toBuffer())));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const making: boolean[] = [];
    registerCloudProfiles({
      making: (on) => making.push(on),
      handle: (channel, fn) => void handlers.set(channel, fn as (...args: unknown[]) => unknown),
      profiles: () => [], gameDir: (p) => path.join(dir, 'instances', p.id), running: () => false,
      persist: async () => {}, startTask: () => ({ progress: () => {}, finish: () => {} }) as never,
      session: () => ({ server: `http://127.0.0.1:${port}`, token: 't' }), signedIn: () => true,
      pack: async () => ({ gameVersion: '1.21.4' }), snapshot: async () => ({ id: 's' }), restore: async () => {},
      defaults: () => ({}), add: () => {}, linksFile: path.join(dir, 'links.json'), tempDir: path.join(dir, 'tmp'),
    });
    try {
      await assert.rejects(handlers.get('cloud:restore')!('abcdefgh-1') as Promise<string>);
      assert.deepEqual(await fs.readdir(path.join(dir, 'instances')).catch(() => []), []);
      // a launcher update waits until it is over
      assert.deepEqual(making, [true, false]);
    } finally {
      server.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('two SlashClient accounts on one computer', () => {
  /** A server that keeps each account's copies apart (the token is the account's id), like profileCloud.ts. */
  async function setup() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-owners-'));
    await fs.mkdir(path.join(dir, 'game'));
    const copies: Record<string, Record<string, { revision: number; device: string }>> = { a: {}, b: {} };
    const server = http.createServer(async (req, res) => {
      const who = req.headers.authorization!.slice('Bearer '.length);
      const url = new URL(req.url!, 'http://x');
      const id = url.pathname.split('/')[3];
      const answer = (status: number, body: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (url.pathname === '/v1/me') return answer(200, { id: who });
      if (!id) return answer(200, { profiles: Object.entries(copies[who]).map(([cloudId, c]) => ({ id: cloudId, ...c })) });
      const old = copies[who][id];
      if (req.method === 'GET') return old ? answer(200, { profile: { id, ...old } }) : answer(404, { error: 'not_found' });
      if (req.method === 'DELETE') {
        delete copies[who][id];
        return answer(200, {});
      }
      for await (const _ of req);
      if (old && !url.searchParams.has('force') && Number(url.searchParams.get('base')) !== old.revision) return answer(409, { error: 'cloud_conflict' });
      copies[who][id] = { revision: (old?.revision ?? 0) + 1, device: 'this PC' };
      return answer(200, { profile: { id, ...copies[who][id] } });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;
    const linksFile = path.join(dir, 'links.json');
    const profile = newProfile({ name: 'P', versionId: '1.21.4', loader: 'fabric' });
    profile.id = 'p1';
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const said: string[] = [];
    const state = { account: 'a' };
    const start = () => registerCloudProfiles({
      handle: (channel, fn) => void handlers.set(channel, fn as (...args: unknown[]) => unknown),
      profiles: () => [profile], gameDir: () => path.join(dir, 'game'), running: () => false,
      persist: async () => {}, startTask: () => ({ progress: () => {}, finish: (_ok: boolean, message: string) => void said.push(message) }) as never,
      session: () => ({ server: `http://127.0.0.1:${port}`, token: state.account }), signedIn: () => true,
      pack: async (_p, out) => { await fs.writeFile(out, 'x'); return { gameVersion: '1.21.4' }; }, snapshot: async () => ({ id: 's' }), restore: async () => {},
      defaults: () => ({}), add: () => {}, linksFile, tempDir: path.join(dir, 'tmp'),
    });
    /** A game session: settings changed in it are changes to send. */
    const play = async (cloud: ReturnType<typeof start>, account: string) => {
      state.account = account;
      profile.memoryMb++;
      await cloud.afterGame('p1');
    };
    const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args) as Promise<any>;
    return { copies, linksFile, state, said, start, play, call, close: async () => { server.close(); await fs.rm(dir, { recursive: true, force: true }); } };
  }

  it('a profile of one account is not sent to another by itself, and each has a copy of its own', async () => {
    const { copies, state, said, start, play, call, close } = await setup();
    try {
      const cloud = start();
      await call('cloud:upload', 'p1');
      const [id] = Object.keys(copies.a);
      // saved on the first account's other computer
      copies.a[id] = { revision: 2, device: 'other PC' };
      said.length = 0;
      await play(cloud, 'b');
      await play(cloud, 'b');
      assert.deepEqual([copies.b, said], [{}, []]);
      const other = await call('cloud:status', 'p1');
      assert.deepEqual([other.signedIn, other.link, other.action], [true, undefined, undefined]);
      assert.deepEqual((await call('cloud:list')).local, {});
      await assert.rejects(call('cloud:download', 'p1'), /nie jest zapisany/);

      // sent by the player: a copy of its own, from then on kept up to date
      await call('cloud:upload', 'p1');
      await play(cloud, 'b');
      const [own] = Object.keys(copies.b);
      assert.notEqual(own, id);
      assert.deepEqual(copies.b[own], { revision: 2, device: 'this PC' });

      // the first account's link is as it was: the other computer's copy is not written over
      await play(cloud, 'a');
      assert.deepEqual(copies.a, { [id]: { revision: 2, device: 'other PC' } });
      assert.match(said.at(-1)!, /wybierz, którą wersję zostawić/);
      // deleting one account's copy leaves the other's link
      state.account = 'a';
      await call('cloud:delete', id);
      assert.equal((await call('cloud:status', 'p1')).link, undefined);
      state.account = 'b';
      assert.equal((await call('cloud:status', 'p1')).link.cloudId, own);
    } finally {
      await close();
    }
  });

  it('a link from an older launcher goes to the account that has the copy', async () => {
    const { copies, linksFile, start, play, close } = await setup();
    try {
      await fs.writeFile(linksFile, JSON.stringify({ p1: link(3) }));
      copies.a['abcdefgh-1'] = { revision: 3, device: 'this PC' };
      const cloud = start();
      await play(cloud, 'b');
      assert.deepEqual(copies.b, {});
      await play(cloud, 'a');
      assert.equal(copies.a['abcdefgh-1'].revision, 4);
      const saved = await new CloudLinks(linksFile).get('p1');
      assert.deepEqual([saved?.owner, saved?.revision], ['a', 4]);
    } finally {
      await close();
    }
  });
});
