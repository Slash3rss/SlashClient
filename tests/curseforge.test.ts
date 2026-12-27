import AdmZip from 'adm-zip';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  checkCurseForgeUpdates, curseForgeMoveCheck, curseForgePackIcon, CurseForgeUnavailable, filePage, installCurseForgePack, installCurseForgeProject, listCurseForgeVersions, logoOf, packByName, parseCurseManifest,
  searchCurseForge, setCurseForgeServer, updateCurseForgePack,
  type CfFile, type CfMod,
} from '../src/main/curseforge';
import { dropOldPackFiles, listInstalled, writePackSnapshot } from '../src/main/modrinth';

const sha1 = (b: Buffer) => createHash('sha1').update(b).digest('hex');
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-cf-'));

/** What the fake CurseForge (behind the fake SlashClient server) knows. */
const blobs: Record<string, Buffer> = {
  'jei.jar': Buffer.from('JEI'),
  'lib.jar': Buffer.from('library'),
  'faithful.zip': Buffer.from('resource pack'),
  'new.jar': Buffer.from('new mod'),
  'needy.jar': Buffer.from('needs a library that is gone'),
};
const mods: CfMod[] = [
  { id: 1, name: 'JEI', slug: 'jei', summary: '', downloadCount: 0, classId: 6, links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/jei' } },
  { id: 2, name: 'Library', slug: 'lib', summary: '', downloadCount: 0, classId: 6, links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/lib' } },
  { id: 3, name: 'Kept Mod', slug: 'kept', summary: '', downloadCount: 0, classId: 6, allowModDistribution: false, links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/kept' } },
  { id: 4, name: 'Faithful', slug: 'faithful', summary: '', downloadCount: 0, classId: 12, links: { websiteUrl: 'https://www.curseforge.com/minecraft/texture-packs/faithful' } },
  { id: 5, name: 'New Mod', slug: 'new', summary: '', downloadCount: 0, classId: 6, links: { websiteUrl: 'https://www.curseforge.com/minecraft/mc-mods/new' } },
  { id: 8, name: 'Needy', slug: 'needy', summary: '', downloadCount: 0, classId: 6 },
  // no file for this game version
  { id: 9, name: 'Old Library', slug: 'old-lib', summary: '', downloadCount: 0, classId: 6 },
];
/** CurseForge's numbers of the loaders; a file that names none (from before they were noted) is Forge's. */
const loaderOf = (f: CfFile) => ({ Forge: 1, Fabric: 4, Quilt: 5 } as Record<string, number>)[f.gameVersions.at(-1)!];
/** A project as the API gives it: with its newest file for each game version, loader and kind of release. */
const withIndex = (m: CfMod): CfMod => {
  const newest = new Map<string, NonNullable<CfMod['latestFilesIndexes']>[number]>();
  for (const f of files.filter((x) => x.modId === m.id).sort((a, b) => a.id - b.id)) newest.set(`${f.gameVersions} ${f.releaseType}`, { gameVersion: f.gameVersions[0], fileId: f.id, modLoader: loaderOf(f) });
  return { ...m, latestFilesIndexes: [...newest.values()] };
};
const file = (id: number, modId: number, name: string, extra: Partial<CfFile> = {}): CfFile => ({
  id, modId, displayName: name, fileName: name, releaseType: 1, fileDate: '2026-01-01T00:00:00Z', fileLength: blobs[name]?.length ?? 1, downloadCount: 0,
  downloadUrl: `https://edge.test/files/${name}`, gameVersions: ['1.20.1', 'Fabric'], hashes: [{ value: sha1(blobs[name] ?? Buffer.from('')), algo: 1 }], dependencies: [], ...extra,
});
let files: CfFile[] = [];
let keyMissing = false;
const asked: string[] = [];

const realFetch = globalThis.fetch;
beforeEach(() => {
  keyMissing = false;
  asked.length = 0;
  files = [
    file(11, 1, 'jei.jar', { dependencies: [{ modId: 2, relationType: 3 }, { modId: 5, relationType: 2 }] }),
    file(21, 2, 'lib.jar'),
    // the author keeps this one on CurseForge: no link
    file(31, 3, 'kept.jar', { downloadUrl: null }),
    file(41, 4, 'faithful.zip'),
    file(51, 5, 'new.jar'),
    file(81, 8, 'needy.jar', { dependencies: [{ modId: 9, relationType: 3 }, { modId: 2, relationType: 3 }] }),
  ];
  setCurseForgeServer('https://slash.test');
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    asked.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
    if (url.host === 'edge.test') {
      const blob = blobs[path.basename(url.pathname)];
      return blob ? new Response(new Uint8Array(blob)) : new Response('', { status: 404 });
    }
    assert.equal(url.host, 'slash.test', 'CurseForge is only reached through the SlashClient server');
    if (keyMissing) return Response.json({ error: 'curseforge_unavailable' }, { status: 503 });
    const p = url.pathname.replace('/v1/curseforge', '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (p === '/mods/search') return Response.json({ data: mods, pagination: { totalCount: mods.length } });
    if (p === '/mods') return Response.json({ data: mods.filter((m) => body.modIds.includes(m.id)).map(withIndex) });
    if (p === '/mods/files') return Response.json({ data: files.filter((f) => body.fileIds.includes(f.id)) });
    let m = /^\/mods\/(\d+)$/.exec(p);
    if (m) return Response.json({ data: mods.find((x) => x.id === Number(m![1])) });
    m = /^\/mods\/(\d+)\/files$/.exec(p);
    const type = Number(url.searchParams.get('modLoaderType'));
    if (m) return Response.json({ data: files.filter((f) => f.modId === Number(m![1]) && (!type || (loaderOf(f) ?? 1) === type)) });
    m = /^\/mods\/(\d+)\/files\/(\d+)$/.exec(p);
    if (m) return Response.json({ data: files.find((f) => f.id === Number(m![2])) });
    return new Response('', { status: 404 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function packZip(dir: string, name: string, list: { projectID: number; fileID: number; required?: boolean }[], extra: (zip: AdmZip) => void = () => {}) {
  const zip = new AdmZip();
  zip.addFile('manifest.json', Buffer.from(JSON.stringify({
    manifestType: 'minecraftModpack', manifestVersion: 1, name: 'Test CF Pack', version: '1.0',
    minecraft: { version: '1.20.1', modLoaders: [{ id: 'fabric-0.15.7', primary: true }] },
    files: list.map((f) => ({ required: true, ...f })), overrides: 'overrides',
  })));
  zip.addFile('overrides/config/pack.txt', Buffer.from(name));
  extra(zip);
  const out = path.join(dir, `${name}.zip`);
  zip.writeZip(out);
  return out;
}

describe('curseforge manifest', () => {
  it('reads the game version, loader and files of a modpack', () => {
    const m = parseCurseManifest(JSON.stringify({
      manifestType: 'minecraftModpack', name: 'All the Mods', version: '1.2',
      minecraft: { version: '1.20.1', modLoaders: [{ id: 'fabric-0.15.0' }, { id: 'forge-47.2.0', primary: true }] },
      files: [{ projectID: 1, fileID: 11, required: true }, { projectID: 2, fileID: 21, required: false }, { projectID: 'x', fileID: 3 }],
      overrides: 'overrides',
    }));
    assert.equal(m.name, 'All the Mods');
    assert.equal(m.gameVersion, '1.20.1');
    assert.equal(m.loader, 'forge');
    assert.equal(m.loaderVersion, '47.2.0');
    assert.deepEqual(m.files, [{ projectID: 1, fileID: 11, required: true }, { projectID: 2, fileID: 21, required: false }]);
    assert.equal(m.overrides, 'overrides');
    assert.equal(m.recommendedRam, undefined);
  });

  it("reads the memory the pack's authors recommend, leaving odd values out", () => {
    const pack = (recommendedRam: unknown) => parseCurseManifest(JSON.stringify({ manifestType: 'minecraftModpack', minecraft: { version: '1.21.1', modLoaders: [{ id: 'neoforge-21.1.77', primary: true }], recommendedRam } }));
    assert.equal(pack(10240).recommendedRam, 10240);
    assert.equal(pack('8192').recommendedRam, 8192);
    assert.equal(pack(512).recommendedRam, undefined);
    assert.equal(pack('a lot').recommendedRam, undefined);
  });

  it('understands NeoForge ids with the game version inside, and packs without a loader', () => {
    const neo = parseCurseManifest(JSON.stringify({ manifestType: 'minecraftModpack', minecraft: { version: '1.20.1', modLoaders: [{ id: 'neoforge-1.20.1-47.1.84', primary: true }] } }));
    assert.equal(neo.loader, 'neoforge');
    assert.equal(neo.loaderVersion, '47.1.84');
    const vanilla = parseCurseManifest(JSON.stringify({ manifestType: 'minecraftModpack', minecraft: { version: '1.21.1', modLoaders: [] } }));
    assert.equal(vanilla.loader, 'vanilla');
  });

  it('refuses what is not a CurseForge modpack', () => {
    assert.throws(() => parseCurseManifest('{"formatVersion":1}'), /To nie jest modpack CurseForge/);
    assert.throws(() => parseCurseManifest('not json'), /To nie jest modpack CurseForge/);
  });
});

describe('curseforge modpack install', () => {
  it('installs the files by class, checks them by SHA1, copies overrides and lists the files kept on CurseForge', async () => {
    const dir = await tmp();
    const game = path.join(dir, 'game');
    const zip = await packZip(dir, 'v1', [{ projectID: 1, fileID: 11 }, { projectID: 3, fileID: 31 }, { projectID: 4, fileID: 41 }, { projectID: 2, fileID: 21, required: false }]);
    const info = await installCurseForgePack(zip, game);
    assert.equal(info.loader, 'fabric');
    assert.equal(info.loaderVersion, '0.15.7');
    assert.equal(info.gameVersion, '1.20.1');
    assert.deepEqual(await fs.readdir(path.join(game, 'mods')), ['jei.jar']);
    assert.deepEqual(await fs.readdir(path.join(game, 'resourcepacks')), ['faithful.zip']);
    assert.equal(await fs.readFile(path.join(game, 'config', 'pack.txt'), 'utf8'), 'v1');
    assert.deepEqual(info.manual, [{ title: 'Kept Mod', fileName: 'kept.jar', url: 'https://www.curseforge.com/minecraft/mc-mods/kept/download/31', folder: 'mods', sha1: sha1(Buffer.from('')), size: 1 }]);
    // the file without a link is never fetched some other way
    assert.ok(!asked.some((a) => a.includes('kept.jar')));
  });

  it('a file whose SHA1 does not match fails the install', async () => {
    const dir = await tmp();
    files[0].hashes = [{ value: '0'.repeat(40), algo: 1 }];
    const zip = await packZip(dir, 'bad', [{ projectID: 1, fileID: 11 }]);
    await assert.rejects(installCurseForgePack(zip, path.join(dir, 'game')), /SHA1/);
  });

  it('refuses overrides and file names that would escape the game folder', async () => {
    const dir = await tmp();
    const zip = await packZip(dir, 'evil', [], (z) => {
      // AdmZip cleans "../" on add, so the name is set on the entry itself
      z.addFile('overrides/x.txt', Buffer.from('evil'));
      z.getEntry('overrides/x.txt')!.entryName = 'overrides/../../outside.txt';
    });
    await assert.rejects(installCurseForgePack(zip, path.join(dir, 'game')), /Niebezpieczna ścieżka/);
    await assert.rejects(fs.access(path.join(dir, 'outside.txt')));

    // a file name from the API with a path in it lands in mods/ by its base name only
    files[0].fileName = '../../jei.jar';
    const safe = await packZip(dir, 'names', [{ projectID: 1, fileID: 11 }]);
    await installCurseForgePack(safe, path.join(dir, 'game2'));
    assert.deepEqual(await fs.readdir(path.join(dir, 'game2', 'mods')), ['jei.jar']);
  });

  it('an update removes files the new version dropped and keeps the player\'s files', async () => {
    const dir = await tmp();
    const game = path.join(dir, 'game');
    await installCurseForgePack(await packZip(dir, 'v1', [{ projectID: 1, fileID: 11 }, { projectID: 2, fileID: 21 }]), game);
    await fs.mkdir(path.join(game, 'saves', 'World'), { recursive: true });
    await fs.writeFile(path.join(game, 'saves', 'World', 'level.dat'), 'world');
    await updateCurseForgePack(await packZip(dir, 'v2', [{ projectID: 1, fileID: 11 }, { projectID: 5, fileID: 51 }]), game);
    assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['jei.jar', 'new.jar']);
    assert.equal(await fs.readFile(path.join(game, 'config', 'pack.txt'), 'utf8'), 'v2');
    assert.equal(await fs.readFile(path.join(game, 'saves', 'World', 'level.dat'), 'utf8'), 'world');
    // a mod switched off stays off, once
    await fs.rename(path.join(game, 'mods', 'jei.jar'), path.join(game, 'mods', 'jei.jar.disabled'));
    await updateCurseForgePack(await packZip(dir, 'v3', [{ projectID: 1, fileID: 11 }, { projectID: 5, fileID: 51 }]), game);
    assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['jei.jar.disabled', 'new.jar']);
  });

  it('an update removes the old version of a mod the pack carries inside itself', async () => {
    const dir = await tmp();
    const game = path.join(dir, 'game');
    const carrying = (name: string, mod: string) => packZip(dir, name, [{ projectID: 5, fileID: 51 }], (z) => {
      z.addFile(`overrides/mods/${mod}`, Buffer.from(mod));
      z.addFile('overrides/mods/kept.jar', Buffer.from('kept'));
    });
    await installCurseForgePack(await carrying('v1', 'own-1.jar'), game);
    await fs.rename(path.join(game, 'mods', 'kept.jar'), path.join(game, 'mods', 'kept.jar.disabled'));
    await updateCurseForgePack(await carrying('v2', 'own-2.jar'), game);
    assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['kept.jar.disabled', 'new.jar', 'own-2.jar']);
  });
});

describe('curseforge content', () => {
  it('installs a mod with its required dependencies and tracks them as CurseForge items', async () => {
    const game = await tmp();
    const res = await installCurseForgeProject(game, '1', 'mod', '1.20.1', 'fabric');
    assert.deepEqual(res.installed, ['JEI', 'Library']);
    assert.deepEqual(res.manual, []);
    const items = await listInstalled(game);
    assert.deepEqual(items.map((i) => [i.filename, i.projectId, i.source]), [['jei.jar', '1', 'curseforge'], ['lib.jar', '2', 'curseforge']]);
    assert.ok(asked.some((a) => a.startsWith('GET /v1/curseforge/mods/1/files')));
  });

  it('keeps a mod whose library has no version for this game, and names the library', async () => {
    const game = await tmp();
    const res = await installCurseForgeProject(game, '8', 'mod', '1.20.1', 'fabric');
    assert.deepEqual(res, { installed: ['Needy', 'Library'], manual: [], missing: ['Old Library'] });
    assert.deepEqual((await listInstalled(game)).map((i) => [i.filename, i.source]), [['lib.jar', 'curseforge'], ['needy.jar', 'curseforge']]);
  });

  it('finds and installs Fabric mods in a Quilt profile', async () => {
    const game = await tmp();
    assert.deepEqual((await installCurseForgeProject(game, '1', 'mod', '1.20.1', 'quilt')).installed, ['JEI', 'Library']);
    // one file for both loaders is listed once
    files.push(file(12, 1, 'jei-quilt.jar', { gameVersions: ['1.20.1', 'Quilt'] }));
    assert.deepEqual((await listCurseForgeVersions('1', 'mod', '1.20.1', 'quilt')).map((v) => v.id).sort(), ['11', '12']);
    asked.length = 0;
    await searchCurseForge({ query: '', type: 'mod', loader: 'quilt' });
    await searchCurseForge({ query: '', type: 'modpack', loader: 'quilt' });
    assert.deepEqual(asked.map((a) => /modLoaderType=(\d)/.exec(a)?.[1]), ['4', '5']);
  });

  it('an update whose download fails keeps the version the player had', async () => {
    const game = await tmp();
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric');
    // a newer file that the CDN does not have
    files.push(file(22, 2, 'lib-2.jar', { fileLength: 5, hashes: [{ value: 'a'.repeat(40), algo: 1 }] }));
    await assert.rejects(installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric', undefined, '22'));
    // a file of another project is refused, whatever the server answers
    await assert.rejects(installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric', undefined, '11'), /nie nale.y do tego projektu/);
    assert.deepEqual(await fs.readdir(path.join(game, 'mods')), ['lib.jar']);
    assert.deepEqual((await listInstalled(game)).map((i) => i.filename), ['lib.jar']);
  });

  it('an update to a file name that differs only in capitals keeps the mod', async () => {
    const game = await tmp();
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric');
    blobs['Lib.jar'] = Buffer.from('lib 2');
    files.push(file(23, 2, 'Lib.jar'));
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric', undefined, '23');
    assert.deepEqual(await fs.readdir(path.join(game, 'mods')), ['Lib.jar']);
    assert.equal(await fs.readFile(path.join(game, 'mods', 'Lib.jar'), 'utf8'), 'lib 2');
    assert.deepEqual((await listInstalled(game)).map((i) => [i.filename, i.projectId]), [['Lib.jar', '2']]);
  });

  it('a mod of the modpack updated under the same file name stays the modpack\'s', async () => {
    const game = await tmp();
    await fs.mkdir(path.join(game, 'mods'), { recursive: true });
    await fs.writeFile(path.join(game, 'mods', 'lib.jar'), 'old');
    await writePackSnapshot(game, [{ path: 'mods/lib.jar', sha1: createHash('sha1').update('old').digest('hex') }]);
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric');
    await dropOldPackFiles(game, () => false);
    assert.deepEqual(await fs.readdir(path.join(game, 'mods')), []);
  });

  it('a mod switched off stays off when its new version has the same file name', async () => {
    const game = await tmp();
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric');
    await fs.rename(path.join(game, 'mods', 'lib.jar'), path.join(game, 'mods', 'lib.jar.disabled'));
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric');
    assert.deepEqual(await fs.readdir(path.join(game, 'mods')), ['lib.jar.disabled']);
  });

  it('a file the author keeps on CurseForge comes back as "download manually" with its page', async () => {
    const game = await tmp();
    const res = await installCurseForgeProject(game, '3', 'mod', '1.20.1', 'fabric');
    assert.deepEqual(res.installed, []);
    assert.deepEqual(res.manual, [{ title: 'Kept Mod', fileName: 'kept.jar', url: 'https://www.curseforge.com/minecraft/mc-mods/kept/download/31', folder: 'mods', sha1: sha1(Buffer.from('')), size: 1 }]);
    assert.deepEqual(await fs.readdir(path.join(game, 'mods')).catch(() => []), []);
  });

  it('without a key on the server, CurseForge says it is unavailable', async () => {
    keyMissing = true;
    await assert.rejects(searchCurseForge({ query: 'jei', type: 'mod' }), (err) => err instanceof CurseForgeUnavailable);
    keyMissing = false;
    const res = await searchCurseForge({ query: 'jei', type: 'mod', gameVersion: '1.20.1', loader: 'fabric' });
    assert.equal(res.hits[0].title, 'JEI');
    assert.equal(res.hits[2].manualOnly, true);
  });
});

describe('curseforge download links and pack icons', () => {
  it('links a file kept on CurseForge to its download page, in the project\'s own section', () => {
    const page = (section: string, slug: string) => ({ links: { websiteUrl: `https://www.curseforge.com/minecraft/${section}/${slug}` } });
    assert.equal(filePage({ id: 3, ...page('mc-mods', 'kept') }, 31), 'https://www.curseforge.com/minecraft/mc-mods/kept/download/31');
    assert.equal(filePage({ id: 4, ...page('texture-packs', 'faithful') }, 41), 'https://www.curseforge.com/minecraft/texture-packs/faithful/download/41');
    assert.equal(filePage({ id: 7, ...page('shaders', 'bsl') }, 71), 'https://www.curseforge.com/minecraft/shaders/bsl/download/71');
    assert.equal(filePage({ id: 8, ...page('modpacks', 'atm10') }, 81), 'https://www.curseforge.com/minecraft/modpacks/atm10/download/81');
    // no page address from the API: built from the slug and class
    assert.equal(filePage({ id: 9, slug: 'sodium', classId: 6 }, 91), 'https://www.curseforge.com/minecraft/mc-mods/sodium/download/91');
    assert.equal(filePage({ id: 9, slug: 'x', classId: 6552, links: { websiteUrl: 'https://www.curseforge.com/minecraft/shaders/x/' } }, 1), 'https://www.curseforge.com/minecraft/shaders/x/download/1');
  });

  it('the version picker links a kept file to its download page too', async () => {
    const versions = await listCurseForgeVersions('3', 'mod', '1.20.1', 'fabric');
    assert.equal(versions.find((v) => v.id === '31')?.manualUrl, 'https://www.curseforge.com/minecraft/mc-mods/kept/download/31');
  });

  it('takes a project logo only from CurseForge\'s image host, thumbnail first', () => {
    assert.equal(logoOf({ logo: { thumbnailUrl: 'https://media.forgecdn.net/avatars/thumbnails/1/2/256/256/a.png', url: 'https://media.forgecdn.net/avatars/1/2/a.png' } }), 'https://media.forgecdn.net/avatars/thumbnails/1/2/256/256/a.png');
    assert.equal(logoOf({ logo: { thumbnailUrl: '', url: 'https://media.forgecdn.net/avatars/1/2/a.webp' } }), 'https://media.forgecdn.net/avatars/1/2/a.webp');
    assert.equal(logoOf({ logo: { url: 'https://evil.example/a.png' } }), undefined);
    assert.equal(logoOf({ logo: null }), undefined);
  });

  it('finds a zip\'s pack among search hits by its exact name', () => {
    const hit = (title: string) => ({ id: title, slug: title, title, description: '', author: '', downloads: 0, categories: [] });
    const hits = [hit('All the Mods 10 - ATM10 Sky'), hit('All the Mods 10 - ATM10'), hit('Prominence™ II: Hasturian Era')];
    assert.equal(packByName(hits, 'all the mods 10 - ATM10')?.id, 'All the Mods 10 - ATM10');
    assert.equal(packByName(hits, 'Prominence II: Hasturian Era')?.id, 'Prominence™ II: Hasturian Era');
    assert.equal(packByName(hits, 'All the Mods'), undefined);
    assert.equal(packByName(hits, ''), undefined);
  });

  it('a modpack zip\'s icon: by the manifest\'s projectID, else by its name', async () => {
    const logo = 'https://media.forgecdn.net/avatars/thumbnails/6/6/256/256/big.png';
    mods.push({ id: 6, name: 'Big Pack', slug: 'big', summary: '', downloadCount: 0, classId: 4471, logo: { thumbnailUrl: logo } });
    try {
      assert.equal(await curseForgePackIcon({ name: 'whatever', projectID: 6 }), logo);
      assert.equal(await curseForgePackIcon({ name: 'Big Pack' }), logo);
      assert.equal(await curseForgePackIcon({ name: 'Unknown Pack' }), undefined);
    } finally {
      mods.pop();
    }
    const manifest = parseCurseManifest(JSON.stringify({ manifestType: 'minecraftModpack', name: 'P', projectID: 6, minecraft: { version: '1.20.1', modLoaders: [] }, files: [] }));
    assert.equal(manifest.projectID, 6);
    assert.equal(parseCurseManifest(JSON.stringify({ manifestType: 'minecraftModpack', name: 'P', projectID: 'x', minecraft: { version: '1.20.1' } })).projectID, undefined);
  });
});

describe('curseforge: moving a profile to another game version', () => {
  it('finds what a CurseForge mod is and its newest release with a link for the target version', async () => {
    const game = await tmp();
    await installCurseForgeProject(game, '1', 'mod', '1.20.1', 'fabric');
    const later = (day: number) => `2026-02-0${day}T00:00:00Z`;
    files.push(
      file(12, 1, 'jei-2.jar', { gameVersions: ['1.21.4', 'Fabric'], fileDate: later(1) }),
      // a newer beta: the release still wins
      file(13, 1, 'jei-3-beta.jar', { gameVersions: ['1.21.4', 'Fabric'], fileDate: later(2), releaseType: 2 }),
      // without a link: the launcher could not fetch it
      file(23, 2, 'lib-2.jar', { gameVersions: ['1.21.4', 'Fabric'], fileDate: later(3), downloadUrl: null }),
    );
    const jei = sha1(blobs['jei.jar']);
    const lib = sha1(blobs['lib.jar']);
    asked.length = 0;
    const both = await curseForgeMoveCheck(game, [jei, lib], '1.21.4', ['quilt', 'fabric']);
    assert.deepEqual([Object.keys(both.current).length, Object.keys(both.target)], [2, [jei]]);
    // however many mods and loaders: what they are now, their projects, the newest files
    assert.equal(asked.length, 3);
    const res = await curseForgeMoveCheck(game, [jei, 'not-from-curseforge'], '1.21.4', ['fabric']);
    assert.deepEqual(Object.keys(res.current), [jei]);
    assert.deepEqual([res.current[jei].id, res.current[jei].project_id, res.current[jei].source], ['11', 'cf:1', 'curseforge']);
    assert.deepEqual(res.current[jei].dependencies, [{ project_id: 'cf:2', dependency_type: 'required' }]);
    assert.equal(res.target[jei].id, '12');
    assert.deepEqual(res.target[jei].game_versions, ['1.21.4']);
    assert.deepEqual(res.target[jei].loaders, ['fabric']);
    assert.deepEqual(res.projects, [{ id: 'cf:1', title: 'JEI' }]);
  });
});

describe('curseforge updates', () => {
  it('offers none for a mod the player deleted in the folder', async () => {
    const game = await tmp();
    await installCurseForgeProject(game, '2', 'mod', '1.20.1', 'fabric', undefined, '21');
    files.push(file(22, 2, 'new.jar', { fileDate: '2026-02-01T00:00:00Z' }));
    assert.deepEqual((await checkCurseForgeUpdates(game, '1.20.1', 'fabric')).map((u) => u.latestVersionId), ['22']);
    await fs.rm(path.join(game, 'mods', 'lib.jar'));
    assert.deepEqual(await checkCurseForgeUpdates(game, '1.20.1', 'fabric'), []);
  });

  it('asks about all the mods together: newer files for this game version and loader, never a beta for a release', async () => {
    const game = await tmp();
    await installCurseForgeProject(game, '1', 'mod', '1.20.1', 'fabric');
    await installCurseForgeProject(game, '5', 'mod', '1.20.1', 'fabric');
    const newer = { fileDate: '2026-02-01T00:00:00Z' };
    files.push(
      file(12, 1, 'jei-2.jar', newer),
      file(22, 2, 'lib-2-beta.jar', { ...newer, releaseType: 2 }),
      file(52, 5, 'new-2.jar', { ...newer, gameVersions: ['1.21.4', 'Fabric'] }),
      file(53, 5, 'new-2-forge.jar', { ...newer, gameVersions: ['1.20.1', 'Forge'] }),
    );
    asked.length = 0;
    assert.deepEqual((await checkCurseForgeUpdates(game, '1.20.1', 'fabric')).map((u) => [u.title, u.latestVersionId]), [['JEI', '12']]);
    assert.equal(asked.length, 3);
    // a file from before CurseForge noted loaders is Forge's
    files.push(file(54, 5, 'new-old.jar', { fileDate: '2026-03-01T00:00:00Z', gameVersions: ['1.20.1'] }));
    assert.deepEqual((await checkCurseForgeUpdates(game, '1.20.1', 'forge')).map((u) => u.latestVersionId), ['54']);
  });
});
