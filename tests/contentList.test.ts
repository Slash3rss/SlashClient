import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { binContent } from '../src/main/contentBin';
import { checkUpdates, dropOldPackFiles, findFitting, installProject, readManifest, readPackSnapshot, removeContent, search, writeManifest, writePackSnapshot, type ManifestEntry } from '../src/main/modrinth';

// The launcher's list of installed mods (.slashclient/content.json) against the files in mods/, with a fake Modrinth.
describe('the list of installed mods', () => {
  const real = globalThis.fetch;
  // (zoomify: a library with no version for this game, and one whose file does not come)
  const needs: Record<string, string[]> = { sodium: [], modmenu: ['fabricapi'], fabricapi: [], zoomify: ['oldlib', 'lostlib', 'fabricapi'], oldlib: [], lostlib: [] };
  /** What Modrinth was asked for: the loaders of a version list or an update check, the facets of a search. */
  const asked: unknown[] = [];
  let base: string;
  /** A download of this mod waits until the test lets it go. */
  let hold: { id: string; started: () => void; go: Promise<void> } | undefined;
  before(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-list-'));
    globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const jar = (id: string) => Buffer.from(`jar ${id}`);
      const question = new URL(url).searchParams;
      if (url.startsWith('https://files.test/')) {
        const id = path.basename(url, '.jar');
        if (id === 'lostlib') return new Response('', { status: 404 });
        if (hold?.id === id) {
          hold.started();
          await hold.go;
        }
        return new Response(jar(id));
      }
      const versions = /project\/([a-z]+)\/version/.exec(url)?.[1];
      if (versions) {
        const loaders = JSON.parse(question.get('loaders')!) as string[];
        asked.push(loaders);
        // every mod here has a Fabric version only
        if (!loaders.includes('fabric') || versions === 'oldlib') return Response.json([]);
        return Response.json([{
          id: `v-${versions}`, project_id: versions, name: versions, version_number: '1', version_type: 'release', date_published: '2026-01-01', game_versions: ['1.21'], loaders: ['fabric'],
          files: [{ url: `https://files.test/${versions}.jar`, filename: `${versions}.jar`, primary: true, size: jar(versions).length, hashes: { sha1: createHash('sha1').update(jar(versions)).digest('hex') } }],
          dependencies: needs[versions].map((d) => ({ project_id: d, version_id: null, dependency_type: 'required' })),
        }]);
      }
      const project = /project\/([a-z]+)$/.exec(url)?.[1];
      if (project) return Response.json({ id: project, slug: project, title: project, project_type: 'mod' });
      if (url.includes('/search?')) {
        asked.push(JSON.parse(question.get('facets')!).at(-1));
        return Response.json({ hits: [], total_hits: 0 });
      }
      if (url.endsWith('/version_files')) return Response.json(Object.fromEntries(JSON.parse(String(init!.body)).hashes.map((h: string) => [h, { id: 'v1', project_id: 'sodium', version_number: '1' }])));
      if (url.endsWith('/version_files/update')) {
        asked.push(JSON.parse(String(init!.body)).loaders);
        return Response.json({});
      }
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = real;
    await fs.rm(base, { recursive: true, force: true });
  });
  const install = async (dir: string, id: string) => (await installProject(dir, id, 'mod', '1.21', 'fabric')).installed;
  const listed = async (dir: string) => (await readManifest(dir)).map((m) => m.projectId).sort();

  it('an update to a file name that differs only in capitals keeps the mod, also a switched off one', async () => {
    const dir = path.join(base, 'capitals');
    const mods = path.join(dir, 'mods');
    for (const end of ['', '.disabled']) {
      await install(dir, 'sodium');
      // as an earlier version of the project was called
      await fs.rm(mods, { recursive: true });
      await fs.mkdir(mods);
      await fs.writeFile(path.join(mods, `Sodium.jar${end}`), 'old');
      await writeManifest(dir, (await readManifest(dir)).map((m) => ({ ...m, filename: 'Sodium.jar' })));
      await install(dir, 'sodium');
      assert.deepEqual(await fs.readdir(mods), [`sodium.jar${end}`]);
      assert.equal(await fs.readFile(path.join(mods, `sodium.jar${end}`), 'utf8'), 'jar sodium');
      assert.deepEqual((await readManifest(dir)).map((m) => m.filename), ['sodium.jar']);
      await fs.rm(dir, { recursive: true });
    }
  });

  it('installs a needed library again after the player deleted its file', async () => {
    const dir = path.join(base, 'deleted');
    await install(dir, 'fabricapi');
    await fs.rm(path.join(dir, 'mods/fabricapi.jar'));
    assert.deepEqual(await install(dir, 'modmenu'), ['modmenu', 'fabricapi']);
    // one that is only switched off is there
    await fs.rename(path.join(dir, 'mods/fabricapi.jar'), path.join(dir, 'mods/fabricapi.jar.disabled'));
    assert.deepEqual(await install(dir, 'modmenu'), ['modmenu']);
  });

  it('keeps a mod whose libraries cannot come, and names them', async () => {
    const dir = path.join(base, 'missing');
    assert.deepEqual(await installProject(dir, 'zoomify', 'mod', '1.21', 'fabric'), { installed: ['zoomify', 'fabricapi'], missing: ['oldlib', 'lostlib'] });
    assert.deepEqual(await listed(dir), ['fabricapi', 'zoomify']);
    assert.deepEqual((await fs.readdir(path.join(dir, 'mods'))).sort(), ['fabricapi.jar', 'zoomify.jar']);
    // the chosen project itself: nothing went in, so it is an error as before
    await assert.rejects(install(path.join(base, 'none'), 'oldlib'), /Brak wersji dla Minecraft 1.21/);
  });

  it('finds, installs and updates Fabric mods in a Quilt profile', async () => {
    const dir = path.join(base, 'quilt');
    assert.deepEqual((await installProject(dir, 'modmenu', 'mod', '1.21', 'quilt')).installed, ['modmenu', 'fabricapi']);
    assert.equal((await findFitting('sodium', '1.21', 'quilt'))?.projectId, 'sodium');
    await checkUpdates(dir, '1.21', 'quilt');
    await search({ query: '', type: 'mod', loader: 'quilt' });
    assert.deepEqual([...new Set(asked.splice(0).slice(-5).map(String))], ['quilt,fabric', 'categories:quilt,categories:fabric']);
    // a modpack is made for one loader, and the other loaders run only their own mods
    await search({ query: '', type: 'modpack', loader: 'quilt' });
    await search({ query: '', type: 'mod', loader: 'neoforge' });
    assert.deepEqual(asked.splice(0).map(String), ['categories:quilt', 'categories:neoforge']);
  });

  it('does not bring back a mod removed while another one downloads', async () => {
    const dir = path.join(base, 'meanwhile');
    await install(dir, 'fabricapi');
    let started!: () => void;
    let go!: () => void;
    const downloading = new Promise<void>((r) => (started = r));
    hold = { id: 'sodium', started, go: new Promise((r) => (go = r)) };
    const other = install(dir, 'sodium');
    await downloading;
    await binContent(dir, [{ type: 'mod', filename: 'fabricapi.jar' }]);
    go();
    await other;
    hold = undefined;
    assert.deepEqual(await listed(dir), ['sodium']);
  });

  it('a mod of the modpack updated on its own is still replaced by the modpack\'s next version', async () => {
    const dir = path.join(base, 'pack');
    const mods = path.join(dir, 'mods');
    const old = createHash('sha1').update('old').digest('hex');
    // once as a file the pack links to, once as one it carries inside itself
    for (const entry of [path.join('mods', 'sodium-0.jar'), { path: 'mods/sodium-0.jar', sha1: old }]) {
      await install(dir, 'fabricapi');
      await fs.writeFile(path.join(mods, 'sodium-0.jar'), 'old');
      await writeManifest(dir, [{ type: 'mod', filename: 'sodium-0.jar', projectId: 'sodium', versionId: 'v0', versionNumber: '0', title: 'sodium' }]);
      await writePackSnapshot(dir, [entry, 'mods/other.jar']);
      await install(dir, 'sodium');
      await install(dir, 'zoomify');
      const now = createHash('sha1').update('jar sodium').digest('hex');
      assert.deepEqual(await readPackSnapshot(dir), [typeof entry === 'string' ? 'mods/sodium.jar' : { path: 'mods/sodium.jar', sha1: now }, 'mods/other.jar']);
      await dropOldPackFiles(dir, () => false);
      // the player's own ones stay
      assert.deepEqual((await fs.readdir(mods)).sort(), ['fabricapi.jar', 'zoomify.jar']);
      await fs.rm(dir, { recursive: true });
    }
  });

  it('a mod of the modpack updated under the same file name is still replaced too', async () => {
    const dir = path.join(base, 'pack-same');
    await install(dir, 'fabricapi');
    await fs.writeFile(path.join(dir, 'mods', 'sodium.jar'), 'old');
    await writePackSnapshot(dir, [{ path: 'mods/sodium.jar', sha1: createHash('sha1').update('old').digest('hex') }]);
    await install(dir, 'sodium');
    await dropOldPackFiles(dir, () => false);
    assert.deepEqual(await fs.readdir(path.join(dir, 'mods')), ['fabricapi.jar']);
  });

  it('keeps a damaged list aside before the next install writes a new one', async () => {
    const dir = path.join(base, 'damaged');
    await fs.mkdir(path.join(dir, '.slashclient'), { recursive: true });
    await fs.writeFile(path.join(dir, '.slashclient', 'content.json'), '[{"type":"mod"');
    await install(dir, 'sodium');
    assert.deepEqual(await listed(dir), ['sodium']);
    assert.equal((await fs.readdir(path.join(dir, '.slashclient'))).filter((f) => f.startsWith('content.json.broken-')).length, 1);
  });

  it('keeps every change made at the same moment', async () => {
    const dir = path.join(base, 'together');
    const entry = (id: string) => ({ type: 'mod', filename: `${id}.jar`, projectId: id, versionId: '1', versionNumber: '1', title: id }) as ManifestEntry;
    await writeManifest(dir, ['old1', 'old2', 'old3'].map(entry));
    await Promise.all([install(dir, 'sodium'), install(dir, 'fabricapi'), removeContent(dir, 'mod', 'old1.jar'), removeContent(dir, 'mod', 'old2.jar')]);
    assert.deepEqual(await listed(dir), ['fabricapi', 'old3', 'sodium']);
    assert.deepEqual(await fs.readdir(path.join(dir, '.slashclient')), ['content.json']);
  });
});
