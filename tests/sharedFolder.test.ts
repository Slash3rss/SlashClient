import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { newProfile, profileGameDir, sharingFolder, type Profile } from '../src/main/store';
import { paths } from '../src/main/paths';
import { runSource } from './helpers';

describe('two profiles in one game folder', () => {
  const a = newProfile({ id: 'a' });
  const b = newProfile({ id: 'b', gameDir: path.join(paths.instances, 'a') });
  const c = newProfile({ id: 'c', gameDir: path.join(paths.instances, 'a', 'inside') });
  const d = newProfile({ id: 'ab' });

  it('are told apart from ones next to it', () => {
    assert.deepEqual(sharingFolder(a, [a, b, c, d]).map((p) => p.id), ['b', 'c']);
    assert.deepEqual(sharingFolder(d, [a, b, c, d]), []);
    if (process.platform === 'win32') assert.equal(sharingFolder(a, [newProfile({ id: 'x', gameDir: b.gameDir.toUpperCase() })]).length, 1);
  });

  /** The launcher's real handlers and checks, with these profiles and `playing` running. */
  function launcher(profiles: Profile[], playing: string[] = []) {
    const trashed: string[] = [];
    const store = { profiles, settings: { selectedProfileId: '' } };
    const handlers: Record<string, (id: string, trash?: boolean) => Promise<void>> = {};
    const { profileBusy, worldsAtRest } = runSource('src/main/main.ts', ['const profileBusy =', 'function ownsGameDir(', 'function worldsAtRest(', "handle('profile:delete'"], {
      handle: (name: string, fn: never) => (handlers[name] = fn), store, sharingFolder, profileGameDir, path, paths, persist: async () => {}, t: (s: string) => s,
      games: new Map(playing.map((id) => [id, {}])), launching: new Set(), updating: new Set(), consoleHistory: { forget: async () => {} }, snapshotsDirOf: () => 'snapshots',
      fsp: { stat: async (dir: string) => { if (dir === 'snapshots') throw new Error('none'); } }, shell: { trashItem: async (dir: string) => trashed.push(dir) },
    }, ['profileBusy', 'worldsAtRest']);
    return { remove: (id: string) => handlers['profile:delete'](id, true), trashed, store, profileBusy, worldsAtRest };
  }

  it('deleting one leaves the files the other still plays with', async () => {
    const both = launcher([a, b, d]);
    await both.remove('a');
    assert.deepEqual(both.trashed, []);
    assert.deepEqual(both.store.profiles.map((p) => p.id), ['b', 'ab']);
    const alone = launcher([a, d]);
    await alone.remove('a');
    assert.deepEqual(alone.trashed, [profileGameDir(a)]);
  });

  it('a game in one is a game in the other: no worlds are packed meanwhile', () => {
    const l = launcher([a, b, d], ['b']);
    assert.equal(l.profileBusy('a'), true);
    assert.equal(l.profileBusy('ab'), false);
    assert.throws(() => l.worldsAtRest(a, ['mods', 'worlds']), /zamknij grę/);
    l.worldsAtRest(a, ['mods']);
    l.worldsAtRest(d, ['worlds']);
  });

  it('a snapshot of one waits for the other\'s to end', async () => {
    const { withSnapshotLock, snapshotRuns } = runSource('src/main/main.ts', ['const snapshotBusy ='], {
      store: { profiles: [a, b, d] }, sharingFolder, t: (s: string) => s,
    }, ['withSnapshotLock', 'snapshotRuns']);
    let end = () => {};
    const first = withSnapshotLock(a, () => new Promise<void>((r) => (end = r)));
    assert.deepEqual([a, b, d].map(snapshotRuns), [true, true, false]);
    await assert.rejects(withSnapshotLock(b, async () => {}), /migawki/);
    // and a mod is not swapped while the files are being copied or put back
    const { swappingMods } = runSource('src/main/main.ts', ['async function swappingMods<'], {
      swaps: new Map(), updating: new Set(), profileBusy: () => false, doneUpdating() {}, snapshotRuns, profileById: (id: string) => [a, b, d].find((p) => p.id === id), t: (s: string) => s,
    }, ['swappingMods']);
    await assert.rejects(swappingMods('b', true, async () => 'swapped'), /migawki/);
    assert.equal(await swappingMods('ab', true, async () => 'swapped'), 'swapped');
    end();
    await first;
    assert.equal(snapshotRuns(b), false);
    assert.equal(await swappingMods('b', true, async () => 'swapped'), 'swapped');
  });
});
