import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { binContent } from '../src/main/contentBin';
import { installProject, readManifest, removeContent, writeManifest, type ManifestEntry } from '../src/main/modrinth';

// The launcher's list of installed mods (.slashclient/content.json) against the files in mods/, with a fake Modrinth.
describe('the list of installed mods', () => {
  const real = globalThis.fetch;
  const needs: Record<string, string[]> = { sodium: [], modmenu: ['fabricapi'], fabricapi: [] };
  let base: string;
  /** A download of this mod waits until the test lets it go. */
  let hold: { id: string; started: () => void; go: Promise<void> } | undefined;
  before(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-list-'));
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      const jar = (id: string) => Buffer.from(`jar ${id}`);
      if (url.startsWith('https://files.test/')) {
        const id = path.basename(url, '.jar');
        if (hold?.id === id) {
          hold.started();
          await hold.go;
        }
        return new Response(jar(id));
      }
      const versions = /project\/([a-z]+)\/version/.exec(url)?.[1];
      if (versions) {
        return Response.json([{
          id: `v-${versions}`, project_id: versions, name: versions, version_number: '1', version_type: 'release', date_published: '2026-01-01', game_versions: ['1.21'], loaders: ['fabric'],
          files: [{ url: `https://files.test/${versions}.jar`, filename: `${versions}.jar`, primary: true, size: jar(versions).length, hashes: { sha1: createHash('sha1').update(jar(versions)).digest('hex') } }],
          dependencies: needs[versions].map((d) => ({ project_id: d, version_id: null, dependency_type: 'required' })),
        }]);
      }
      const project = /project\/([a-z]+)$/.exec(url)?.[1];
      if (project) return Response.json({ id: project, title: project });
      throw new Error(`unexpected ${url}`);
    }) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = real;
    await fs.rm(base, { recursive: true, force: true });
  });
  const install = (dir: string, id: string) => installProject(dir, id, 'mod', '1.21', 'fabric');
  const listed = async (dir: string) => (await readManifest(dir)).map((m) => m.projectId).sort();

  it('installs a needed library again after the player deleted its file', async () => {
    const dir = path.join(base, 'deleted');
    await install(dir, 'fabricapi');
    await fs.rm(path.join(dir, 'mods/fabricapi.jar'));
    assert.deepEqual(await install(dir, 'modmenu'), ['modmenu', 'fabricapi']);
    // one that is only switched off is there
    await fs.rename(path.join(dir, 'mods/fabricapi.jar'), path.join(dir, 'mods/fabricapi.jar.disabled'));
    assert.deepEqual(await install(dir, 'modmenu'), ['modmenu']);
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
