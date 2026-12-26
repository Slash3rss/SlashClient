import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { applySnapshot, clearReplacing, createSnapshot, deleteSnapshot, finishReplacing, listSnapshots, markReplacing, restoreSnapshot, wasReplacing } from '../src/main/snapshots';
import { runSource } from './helpers';
import { newProfile } from '../src/main/store';

async function write(root: string, rel: string, data: string) {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), data);
}
const read = (root: string, rel: string) => fs.readFile(path.join(root, rel), 'utf8');
const exists = (p: string) => fs.access(p).then(() => true, () => false);

async function setup() {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-snap-'));
  const game = path.join(base, 'game');
  const dir = path.join(base, 'snapshots', 'profile');
  await write(game, 'mods/a.jar', 'a v1');
  await write(game, 'mods/b.jar', 'b v1');
  await write(game, 'mods/off.jar.disabled', 'off');
  await write(game, 'config/a.json', '{"v":1}');
  await write(game, 'config/sub/deep.toml', 'x=1');
  await write(game, '.slashclient/content.json', '[]');
  await write(game, 'saves/World/level.dat', 'world');
  const profile = newProfile({
    name: 'Pack', versionId: '1.21.1', loader: 'fabric', loaderVersion: '0.16.5',
    modpack: { projectId: 'p', versionId: 'v1', versionNumber: '1.0', title: 'Pack' },
  });
  return { base, game, dir, profile };
}

describe('profile snapshots', () => {
  it('restores mods and config exactly, and the modpack version', async () => {
    const { game, dir, profile } = await setup();
    const snap = await createSnapshot({ dir, gameDir: game, profile, reason: 'update', label: '1.0 → 2.0' });
    assert.equal(snap.files, 6);
    assert.ok(snap.sizeBytes > 0);
    // the update: one mod changed, one removed, one added, config changed and added, the loader moved on
    await write(game, 'mods/a.jar', 'a v2');
    await fs.rm(path.join(game, 'mods/b.jar'));
    await write(game, 'mods/new.jar', 'new');
    await write(game, 'config/a.json', '{"v":2}');
    await write(game, 'config/added.json', '{}');
    await write(game, '.slashclient/modpack-files.json', '["mods/new.jar"]');
    Object.assign(profile, { versionId: '1.21.4', loaderVersion: '0.17.0', modpack: { ...profile.modpack!, versionId: 'v2', versionNumber: '2.0' } });

    const info = await restoreSnapshot(dir, snap.id, game);
    applySnapshot(profile, info);
    assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['a.jar', 'b.jar', 'off.jar.disabled']);
    assert.equal(await read(game, 'mods/a.jar'), 'a v1');
    assert.equal(await read(game, 'config/a.json'), '{"v":1}');
    assert.equal(await read(game, 'config/sub/deep.toml'), 'x=1');
    assert.equal(await exists(path.join(game, 'config/added.json')), false);
    // a file the snapshot did not have is gone as well
    assert.equal(await exists(path.join(game, '.slashclient/modpack-files.json')), false);
    // worlds are not part of a snapshot
    assert.equal(await read(game, 'saves/World/level.dat'), 'world');
    assert.equal(profile.versionId, '1.21.1');
    assert.equal(profile.loaderVersion, '0.16.5');
    assert.equal(profile.modpack?.versionNumber, '1.0');
    // nothing left over from the swap
    assert.deepEqual((await fs.readdir(path.join(game, '.slashclient'))).filter((n) => n.startsWith('restore-')), []);
  });

  it('brings back kubejs scripts, and an old snapshot without them leaves them alone', async () => {
    const { game, dir, profile } = await setup();
    await write(game, 'kubejs/server_scripts/mine.js', 'v1');
    const snap = await createSnapshot({ dir, gameDir: game, profile, reason: 'update' });
    // the account's copy replaced the folder
    await fs.rm(path.join(game, 'kubejs'), { recursive: true });
    await write(game, 'kubejs/server_scripts/theirs.js', 'other');
    await restoreSnapshot(dir, snap.id, game);
    assert.deepEqual(await fs.readdir(path.join(game, 'kubejs/server_scripts')), ['mine.js']);

    // a snapshot taken before these folders were kept: its snapshot.json has no folders
    const meta = path.join(dir, snap.id, 'snapshot.json');
    const info = JSON.parse(await fs.readFile(meta, 'utf8'));
    delete info.folders;
    await fs.writeFile(meta, JSON.stringify(info));
    await fs.rm(path.join(dir, snap.id, 'files', 'kubejs'), { recursive: true });
    await write(game, 'kubejs/server_scripts/mine.js', 'v2');
    await restoreSnapshot(dir, snap.id, game);
    assert.equal(await read(game, 'kubejs/server_scripts/mine.js'), 'v2');
  });

  it('keeps only the newest snapshots and deletes on request', async () => {
    const { game, dir, profile } = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await createSnapshot({ dir, gameDir: game, profile, reason: 'manual', keep: 3, now: 1_700_000_000_000 + i * 1000 })).id);
    const list = await listSnapshots(dir);
    assert.deepEqual(list.map((s) => s.id), [ids[3], ids[2], ids[1]]);
    await deleteSnapshot(dir, ids[2]);
    assert.deepEqual((await listSnapshots(dir)).map((s) => s.id), [ids[3], ids[1]]);
  });

  it('holds what a linked folder has, and restores it without touching the folder it leads to', async () => {
    const { base, game, dir, profile } = await setup();
    const shared = path.join(base, 'shared');
    await write(shared, 'a.toml', 'v=1');
    await fs.rm(path.join(game, 'config'), { recursive: true });
    await fs.symlink(shared, path.join(game, 'config'), 'junction');
    // a link whose target is gone is no reason to have no snapshot
    await fs.symlink(path.join(base, 'gone'), path.join(game, 'mods', 'broken'), 'junction');
    await fs.symlink(game, path.join(shared, 'round'), 'junction');
    const snap = await createSnapshot({ dir, gameDir: game, profile, reason: 'update' });
    await write(shared, 'a.toml', 'v=2');
    await restoreSnapshot(dir, snap.id, game);
    assert.equal(await read(game, 'config/a.toml'), 'v=1');
    assert.equal(await read(shared, 'a.toml'), 'v=2');
    assert.equal(await read(game, 'mods/a.jar'), 'a v1');
  });

  it('refuses ids that are paths', async () => {
    const { game, dir } = await setup();
    await assert.rejects(restoreSnapshot(dir, '../game', game));
    await assert.rejects(deleteSnapshot(dir, '..'));
  });

  it('a profile without mods or config still gets a snapshot that restores to empty', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-snap-'));
    const game = path.join(base, 'game');
    const dir = path.join(base, 'snaps');
    const snap = await createSnapshot({ dir, gameDir: game, profile: newProfile({}), reason: 'manual' });
    assert.equal(snap.files, 0);
    await write(game, 'mods/later.jar', 'x');
    await restoreSnapshot(dir, snap.id, game);
    assert.equal(await exists(path.join(game, 'mods')), false);
  });
});

describe('a launcher closed while a profile\'s files are replaced', () => {
  /** The launcher's real modpack:update handler, with `install` standing in for the download of the new files. */
  function updateHandler(game: string, dir: string, profile: ReturnType<typeof newProfile>, install: () => Promise<unknown>) {
    const handlers: Record<string, (id: string) => Promise<void>> = {};
    const persisted: boolean[] = [];
    const said: string[] = [];
    runSource('src/main/main.ts', ["handle('modpack:update'", 'async function stopReplacing('], {
      handle: (name: string, fn: (id: string) => Promise<void>) => (handlers[name] = fn),
      store: { profiles: [profile] }, profileById: () => profile, profileBusy: () => false, snapshotRuns: () => false, updating: new Set(), doneUpdating: () => {},
      startTask: () => ({ progress: () => {}, finish: (_ok: boolean, message: string) => said.push(message) }),
      downloadPack: async () => ({ file: 'x', version: { versionNumber: '2.0' } }), withSnapshotLock: (_p: unknown, work: () => unknown) => work(),
      createSnapshot, markReplacing, clearReplacing, snapshotsDirOf: () => dir, profileGameDir: () => game, installPackFile: install,
      restoreBefore: async (p: typeof profile, id: string) => applySnapshot(p, await restoreSnapshot(dir, id, game)),
      applyPack: () => {}, fitPackMemory: async () => '', manualNote: () => '', t: (text: string) => text,
      // the mark goes only after the profile's new version is saved
      persist: async () => persisted.push(await wasReplacing(dir)),
    });
    return { update: () => handlers['modpack:update'](profile.id), persisted, said };
  }

  it('puts the old mods, config and version back at the next start', async () => {
    const { game, dir, profile } = await setup();
    let reached = () => {};
    const halfway = new Promise<void>((r) => (reached = r));
    // the old mods are gone, the new ones still download, and the launcher goes away: this update never ends
    void updateHandler(game, dir, profile, async () => {
      await fs.rm(path.join(game, 'mods'), { recursive: true });
      await write(game, 'mods/new.jar', 'new');
      reached();
      return new Promise(() => {});
    }).update();
    await halfway;
    assert.equal(await wasReplacing(dir), true);
    // the list of snapshots stays as it was
    assert.equal((await listSnapshots(dir)).length, 1);
    const done = await finishReplacing(dir, async (id) => applySnapshot(profile, await restoreSnapshot(dir, id, game)));
    assert.equal(done, true);
    assert.deepEqual((await fs.readdir(path.join(game, 'mods'))).sort(), ['a.jar', 'b.jar', 'off.jar.disabled']);
    assert.equal(profile.modpack?.versionNumber, '1.0');
    assert.equal(await wasReplacing(dir), false);
  });

  it('leaves no mark after an update that ended, well or not', async () => {
    const { game, dir, profile } = await setup();
    const good = updateHandler(game, dir, profile, async () => ({ info: {}, manual: [] }));
    await good.update();
    assert.deepEqual(good.persisted, [true]);
    assert.equal(await wasReplacing(dir), false);
    await assert.rejects(updateHandler(game, dir, profile, async () => { throw new Error('offline'); }).update(), /offline/);
    assert.equal(await wasReplacing(dir), false);
  });

  it('goes on without the snapshot, or with a broken mark, and forgets it', async () => {
    const { game, dir, profile } = await setup();
    const snap = await createSnapshot({ dir, gameDir: game, profile, reason: 'update' });
    for (const id of [snap.id, '../../x', '']) {
      await deleteSnapshot(dir, snap.id);
      await markReplacing(dir, id);
      assert.equal(await finishReplacing(dir, async (x) => void (await restoreSnapshot(dir, x, game))), false);
      assert.equal(await wasReplacing(dir), false);
    }
    assert.equal(await read(game, 'mods/a.jar'), 'a v1');
  });
});
