import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createHash } from 'node:crypto';
import AdmZip from 'adm-zip';
import { binContent, restoreContent } from '../src/main/contentBin';
import { copyManualFiles } from '../src/main/manualFiles';
import { checkUpdates, installMrpack, installProject, listInstalled, packDest, readManifest, shareManifest, writeManifest, type ManifestEntry } from '../src/main/modrinth';
import { paths } from '../src/main/paths';
import { countParts } from '../src/main/profilePack';
import { clearUnfinishedCopies, inGame, shareOwnPacks, sharedPacksRoot, usePackSharing } from '../src/main/sharedPacks';

const exists = (p: string) => fs.access(p).then(() => true, () => false);
async function write(file: string, data: string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}
const entry = (type: string, filename: string) => ({ type, filename, projectId: `p-${filename}`, versionId: 'v', title: filename }) as unknown as ManifestEntry;
const names = async (dir: string) => (await listInstalled(dir)).map((i) => i.filename).sort();

describe('shared resource packs', () => {
  const root = paths.root;
  let base: string, a: string, b: string, own: string;
  const on = new Set<string>();
  before(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-packs-'));
    paths.root = path.join(base, 'home');
    [a, b, own] = ['a', 'b', 'own'].map((n) => path.join(base, n));
    usePackSharing((dir) => on.has(dir));
  });
  after(async () => {
    paths.root = root;
    usePackSharing(() => false);
    await fs.rm(base, { recursive: true, force: true });
  });

  it('loses copies cut short at the next start, and nothing else', async () => {
    const folder = path.join(sharedPacksRoot(), 'resourcepacks');
    await write(path.join(folder, '.0669b879.copying/assets/x.png'), 'x');
    await write(path.join(folder, '.git/x'), 'x');
    await write(path.join(folder, 'my.copying/x'), 'x');
    await clearUnfinishedCopies();
    assert.deepEqual((await fs.readdir(folder)).sort(), ['.git', 'my.copying']);
    await fs.rm(folder, { recursive: true });
    // no shared folder at all
    await clearUnfinishedCopies();
  });

  it('says an unpacked pack differs by the names and sizes in it', async () => {
    const [x, y] = ['x', 'y'].map((n) => path.join(base, n));
    const folder = path.join(sharedPacksRoot(), 'resourcepacks');
    for (const dir of [x, y]) await write(path.join(dir, 'resourcepacks/pack/assets/a.png'), 'abc');
    assert.deepEqual(await shareOwnPacks(x), { copied: ['pack'], kept: [] });
    assert.deepEqual(await shareOwnPacks(y), { copied: [], kept: [] });
    await write(path.join(y, 'resourcepacks/pack/assets/a.png'), 'abcd');
    assert.deepEqual(await shareOwnPacks(y), { copied: [], kept: ['pack'] });
    await fs.rm(folder, { recursive: true });
  });

  it('are used by the profiles with it on only, and a profile gets its own back when it is off', async () => {
    await write(path.join(a, 'mods/m.jar'), 'mod');
    await write(path.join(a, 'resourcepacks/one.zip'), 'one');
    await write(path.join(a, 'resourcepacks/folder/pack.mcmeta'), '{}');
    await write(path.join(b, 'resourcepacks/one.zip'), 'another one');
    await write(path.join(b, 'resourcepacks/two.zip.disabled'), 'two');
    await write(path.join(own, 'resourcepacks/mine.zip'), 'mine');
    await writeManifest(a, [entry('mod', 'm.jar'), entry('resourcepack', 'one.zip')]);
    await writeManifest(b, [entry('resourcepack', 'one.zip')]);

    for (const dir of [a, b]) {
      const { copied, kept } = await shareOwnPacks(dir);
      await shareManifest(dir, copied);
      on.add(dir);
      if (dir === a) assert.deepEqual([copied.sort(), kept], [['folder', 'one.zip'], []]);
      // a different pack of the same name is named, never replaced
      else assert.deepEqual([copied, kept], [['two.zip'], ['one.zip']]);
    }
    assert.equal(await fs.readFile(inGame(b, 'resourcepacks/one.zip'), 'utf8'), 'one');
    assert.deepEqual(await names(a), ['folder', 'm.jar', 'one.zip', 'two.zip']);
    assert.deepEqual(await names(b), ['folder', 'one.zip', 'two.zip']);
    assert.deepEqual(await names(own), ['mine.zip']);
    assert.equal((await countParts(b)).resourcepacks, 2);
    // again: the same packs are neither copied nor reported
    assert.deepEqual(await shareOwnPacks(a), { copied: [], kept: [] });

    // a pack installed while sharing: on the shared list, the profile's own note untouched
    await write(inGame(b, 'resourcepacks/new.zip'), 'new');
    await writeManifest(b, [...(await readManifest(b)), entry('resourcepack', 'new.zip')]);
    assert.deepEqual((await readManifest(a)).map((m) => m.filename).sort(), ['m.jar', 'new.zip', 'one.zip']);
    on.delete(b);
    assert.deepEqual(await names(b), ['one.zip', 'two.zip']);
    assert.deepEqual((await readManifest(b)).map((m) => m.filename), ['one.zip']);
    assert.equal(await fs.readFile(inGame(b, 'resourcepacks/one.zip'), 'utf8'), 'another one');
    on.add(b);
  });

  it('come back with "Cofnij", their note too', async () => {
    const { id } = await binContent(b, [{ type: 'resourcepack', filename: 'one.zip' }]);
    assert.ok(!(await names(a)).includes('one.zip'));
    assert.ok(await exists(path.join(a, 'resourcepacks/one.zip')), 'the profile keeps its own copy');
    assert.equal((await restoreContent(b, id)).restored, 1);
    assert.ok((await names(a)).includes('one.zip'));
    assert.ok((await readManifest(a)).some((m) => m.filename === 'one.zip'));
  });

  it('get the packs of a modpack and those downloaded by hand, and nothing gets out of the folder', async () => {
    const shared = path.join(sharedPacksRoot(), 'resourcepacks');
    assert.equal(packDest(a, 'resourcepacks/x.zip'), path.join(shared, 'x.zip'));
    assert.equal(packDest(a, 'mods/x.jar'), path.join(a, 'mods', 'x.jar'));
    assert.equal(packDest(own, 'resourcepacks/x.zip'), path.join(own, 'resourcepacks', 'x.zip'));
    assert.throws(() => packDest(a, 'resourcepacks/../../../x.zip'));
    const from = path.join(base, 'Downloads', 'hand.zip');
    await write(from, 'hand');
    const file = { title: 'Hand', fileName: 'hand.zip', url: '', folder: 'resourcepacks' };
    assert.deepEqual(await copyManualFiles(a, [file], new Map([['resourcepacks/hand.zip', from]])), ['resourcepacks/hand.zip']);
    assert.ok(await exists(path.join(shared, 'hand.zip')));
  });

  it('a pack whose name differs only in letter case is a different pack, not a new version', async () => {
    const c = path.join(base, 'case');
    await write(path.join(sharedPacksRoot(), 'resourcepacks/Case.zip'), 'shared');
    await write(path.join(c, 'resourcepacks/case.zip'), 'mine');
    assert.deepEqual((await shareOwnPacks(c)).kept, ['case.zip']);
    assert.equal(await fs.readFile(path.join(sharedPacksRoot(), 'resourcepacks/Case.zip'), 'utf8'), 'shared');
  });

  it('a modpack never overwrites a shared pack of the same name', async () => {
    const dir = path.join(base, 'pack');
    on.add(dir);
    await write(path.join(sharedPacksRoot(), 'resourcepacks/both.zip'), 'shared');
    await write(path.join(sharedPacksRoot(), 'resourcepacks/off.zip.disabled'), 'shared off');
    const zip = new AdmZip();
    zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ name: 'P', dependencies: { minecraft: '26.3' }, files: [] })));
    for (const n of ['both', 'off', 'fresh']) zip.addFile(`overrides/resourcepacks/${n}.zip`, Buffer.from('from the pack'));
    zip.writeZip(path.join(base, 'p.mrpack'));
    await installMrpack(path.join(base, 'p.mrpack'), dir);
    const read = (n: string) => fs.readFile(path.join(sharedPacksRoot(), 'resourcepacks', n), 'utf8');
    assert.deepEqual([await read('both.zip'), await read('off.zip.disabled'), await read('fresh.zip')], ['shared', 'shared off', 'from the pack']);
    assert.equal(await exists(path.join(sharedPacksRoot(), 'resourcepacks/off.zip')), false);
  });

  it('profiles on different game versions each keep their version of a pack', async () => {
    const [x, y] = ['x', 'y'].map((n) => path.join(base, n));
    on.add(x).add(y);
    const sha1 = (text: string) => createHash('sha1').update(text).digest('hex');
    const version = (id: string, game: string) => ({
      id, project_id: 'pp', version_number: id, version_type: 'release', game_versions: [game], loaders: ['minecraft'], dependencies: [], date_published: '2026-01-01T00:00:00Z',
      files: [{ url: `https://cdn.modrinth.com/${id}`, filename: `pack-${id}.zip`, primary: true, size: id.length, hashes: { sha1: sha1(id) } }],
    });
    const all = [version('for-1.21.4', '1.21.4'), version('for-26.3', '26.3')];
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.host === 'cdn.modrinth.com') return new Response(url.pathname.slice(1));
      const body = init?.body ? JSON.parse(String(init.body)) as { hashes: string[]; game_versions?: string[] } : undefined;
      if (url.pathname.endsWith('/project/other')) return Response.json({ id: 'other', title: 'Other' });
      if (/\/project\/(pp|pack-slug)$/.test(url.pathname)) return Response.json({ id: 'pp', title: 'Pack' });
      const one = all.find((v) => url.pathname.endsWith(`/version/${v.id}`));
      if (one) return Response.json(one);
      const known = (body?.hashes ?? []).filter((h) => all.some((v) => v.files[0].hashes.sha1 === h));
      return Response.json(Object.fromEntries(known.map((h) => [h, body?.game_versions
        ? all.find((v) => v.game_versions[0] === body.game_versions![0]) : all.find((v) => v.files[0].hashes.sha1 === h)])));
    }) as typeof fetch;
    let differ = true;
    usePackSharing((dir) => on.has(dir), () => differ);
    const packs = async () => (await fs.readdir(path.join(sharedPacksRoot(), 'resourcepacks'))).filter((f) => f.startsWith('pack-')).sort();
    try {
      await installProject(x, 'pp', 'resourcepack', '1.21.4', undefined, undefined, 'for-1.21.4');
      // a version of another project is refused, and nothing is written; the project may be named by its slug
      await assert.rejects(installProject(x, 'other', 'resourcepack', '1.21.4', undefined, undefined, 'for-26.3'), /nie nale.y do tego projektu/);
      assert.deepEqual(await packs(), ['pack-for-1.21.4.zip']);
      await installProject(x, 'pack-slug', 'resourcepack', '1.21.4', undefined, undefined, 'for-1.21.4');
      assert.deepEqual(await packs(), ['pack-for-1.21.4.zip']);
      await installProject(x, 'pp', 'resourcepack', '1.21.4', undefined, undefined, 'for-1.21.4');
      assert.deepEqual((await checkUpdates(y, '26.3', 'fabric')).map((u) => u.latestVersionId), ['for-26.3']);
      await installProject(y, 'pp', 'resourcepack', '26.3', undefined, undefined, 'for-26.3');
      assert.deepEqual(await packs(), ['pack-for-1.21.4.zip', 'pack-for-26.3.zip']);
      // neither profile is told to go to the other's version
      assert.deepEqual(await checkUpdates(x, '1.21.4', 'fabric'), []);
      assert.deepEqual(await checkUpdates(y, '26.3', 'fabric'), []);
      assert.deepEqual((await readManifest(x)).filter((m) => m.projectId === 'pp').map((m) => m.versionId).sort(), ['for-1.21.4', 'for-26.3']);
      // one game version everywhere: the older file goes, with its note
      differ = false;
      await installProject(y, 'pp', 'resourcepack', '26.3', undefined, undefined, 'for-26.3');
      assert.deepEqual(await packs(), ['pack-for-26.3.zip']);
      assert.deepEqual((await readManifest(x)).filter((m) => m.projectId === 'pp').map((m) => m.versionId), ['for-26.3']);
    } finally {
      globalThis.fetch = real;
      usePackSharing((dir) => on.has(dir));
    }
  });
});
