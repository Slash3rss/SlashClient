import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { copyInstance, fromCurseForge, fromDawnProfile, fromFeatherVersion, fromLauncherVersion, fromMmcPack, instanceFromFolder, isClientMod, parseCfg, shouldCopy } from '../src/main/importers';

describe('importing other launchers', () => {
  it('reads Prism/MultiMC instances', () => {
    assert.deepEqual(parseCfg('[General]\nname=My pack\niconKey=flame\n'), { name: 'My pack', iconKey: 'flame' });
    assert.deepEqual(fromMmcPack({ components: [{ uid: 'net.minecraft', version: '1.21.4' }, { uid: 'net.fabricmc.fabric-loader', version: '0.16.9' }] }),
      { versionId: '1.21.4', loader: 'fabric', loaderVersion: '0.16.9' });
    assert.deepEqual(fromMmcPack({ components: [{ uid: 'net.minecraft', version: '1.20.1' }, { uid: 'net.minecraftforge', version: '47.3.0' }] }),
      { versionId: '1.20.1', loader: 'forge', loaderVersion: '47.3.0' });
    assert.equal(fromMmcPack({ components: [{ uid: 'net.minecraft', cachedVersion: '1.8.9' }] }).loader, 'vanilla');
  });
  it('reads CurseForge instances', () => {
    assert.deepEqual(fromCurseForge({ gameVersion: '1.20.1', baseModLoader: { name: 'forge-47.3.0', minecraftVersion: '1.20.1' } }),
      { versionId: '1.20.1', loader: 'forge', loaderVersion: '47.3.0' });
    assert.deepEqual(fromCurseForge({ baseModLoader: { name: 'neoforge-1.21.1-21.1.77', minecraftVersion: '1.21.1' } }),
      { versionId: '1.21.1', loader: 'neoforge', loaderVersion: '21.1.77' });
    assert.equal(fromCurseForge({ gameVersion: '1.21.4' }).loader, 'vanilla');
  });
  it('reads official launcher version ids', () => {
    assert.deepEqual(fromLauncherVersion('fabric-loader-0.16.9-1.21.4'), { versionId: '1.21.4', loader: 'fabric', loaderVersion: '0.16.9' });
    assert.deepEqual(fromLauncherVersion('1.20.1-forge-47.3.0'), { versionId: '1.20.1', loader: 'forge', loaderVersion: '47.3.0' });
    assert.deepEqual(fromLauncherVersion('neoforge-21.1.77', '1.21.1'), { versionId: '1.21.1', loader: 'neoforge', loaderVersion: '21.1.77' });
    assert.deepEqual(fromLauncherVersion('latest-release'), { versionId: 'latest-release', loader: 'vanilla', loaderVersion: '' });
  });
  it('reads test versions of a loader and old Forge ids', () => {
    const quilt = { versionId: '1.21.4', loader: 'quilt', loaderVersion: '0.29.0-beta.3' };
    assert.deepEqual(fromLauncherVersion('quilt-loader-0.29.0-beta.3-1.21.4', '1.21.4'), quilt);
    assert.deepEqual(fromLauncherVersion('quilt-loader-0.29.0-beta.3-1.21.4'), quilt);
    assert.equal(fromLauncherVersion('quilt-loader-0.30.0-nightly-1.21.4', '1.21.4').loaderVersion, '0.30.0-nightly');
    assert.deepEqual(fromLauncherVersion('fabric-loader-0.16.9-1.21.4-pre1'), { versionId: '1.21.4-pre1', loader: 'fabric', loaderVersion: '0.16.9' });
    // the version as Forge's own list has it (after the game version)
    assert.deepEqual(fromLauncherVersion('1.12.2-forge1.12.2-14.23.5.2847', '1.12.2'), { versionId: '1.12.2', loader: 'forge', loaderVersion: '14.23.5.2847' });
    assert.deepEqual(fromLauncherVersion('1.7.10-Forge10.13.4.1614-1.7.10', '1.7.10'), { versionId: '1.7.10', loader: 'forge', loaderVersion: '10.13.4.1614-1.7.10' });
  });
  it('unwraps the quoted values Prism writes', () => {
    assert.equal(parseCfg('name="Sodium, \\"Iris\\" i C:\\\\gry"').name, 'Sodium, "Iris" i C:\\gry');
  });
  it('a profile whose folder is .minecraft itself shares it too', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'official-'));
    const same = process.platform === 'win32' ? dir.toUpperCase() : dir;
    await fs.writeFile(path.join(dir, 'launcher_profiles.json'), JSON.stringify({ profiles: {
      a: { name: 'Same', lastVersionId: '1.21.4', gameDir: same + path.sep }, b: { name: 'Own', lastVersionId: '1.21.4', gameDir: path.join(dir, 'own') }, c: { name: 'Default', lastVersionId: '1.21.4' } } }));
    assert.deepEqual((await instanceFromFolder(dir)).map((i) => [i.name, i.sharedDir]), [['Same', true], ['Own', false], ['Default', true]]);
    await fs.rm(dir, { recursive: true, force: true });
  });
  it('shows the official launcher\'s profiles when one version file is damaged', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'official-'));
    const bad = 'fabric-loader-0.16.9-1.21.4';
    await fs.writeFile(path.join(dir, 'launcher_profiles.json'), JSON.stringify({ profiles: { a: { name: 'Good', lastVersionId: '1.21.4' }, b: { name: 'Damaged', lastVersionId: bad } } }));
    await fs.mkdir(path.join(dir, 'versions', bad), { recursive: true });
    await fs.writeFile(path.join(dir, 'versions', bad, `${bad}.json`), '{"id": "fab');
    assert.deepEqual((await instanceFromFolder(dir)).map((i) => [i.name, i.versionId]), [['Good', '1.21.4'], ['Damaged', '1.21.4']]);
  });
  it('copies only player files from a shared .minecraft', () => {
    assert.equal(shouldCopy('saves', true), true);
    assert.equal(shouldCopy('versions', true), false);
    assert.equal(shouldCopy('libraries', true), false);
    assert.equal(shouldCopy('kubejs', false), true);
    assert.equal(shouldCopy('logs', false), false);
  });

  it('reads Dawn profiles and Feather versions', () => {
    assert.deepEqual(fromDawnProfile({ profile: { name: 'Dawn Fabric 26.3', minecraftVersion: '26.3', loader: { kind: 'Fabric', version: '0.19.5' } } }),
      { name: 'Dawn Fabric 26.3', versionId: '26.3', loader: 'fabric', loaderVersion: '0.19.5' });
    assert.equal(fromDawnProfile({ profile: { minecraftVersion: '1.20.1', loader: { kind: 'NeoForge', version: '20.1' } } }).loader, 'neoforge');
    assert.deepEqual(fromDawnProfile({ profile: { minecraftVersion: '1.8.9', loader: { kind: 'Vanilla' } } }), { name: '', versionId: '1.8.9', loader: 'vanilla', loaderVersion: '' });
    assert.deepEqual(fromFeatherVersion('1.21.4-fabric'), { versionId: '1.21.4', loader: 'fabric' });
    assert.deepEqual(fromFeatherVersion('1.8.9'), { versionId: '1.8.9', loader: 'vanilla' });
    assert.ok(isClientMod('dawn-client.jar') && isClientMod('feather-client-1.21.jar') && !isClientMod('sodium.jar'));
    assert.equal(shouldCopy('.dawn', false), false);
    assert.equal(shouldCopy('content-index.json', false), false);
  });

  it("copies a Dawn profile without Dawn's own mod, with its synced settings", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dawn-'));
    const profile = path.join(root, 'profiles', 'dawn-fabric-26-3');
    const game = path.join(profile, 'private-game-content');
    await fs.mkdir(path.join(game, 'mods'), { recursive: true });
    await fs.mkdir(path.join(root, 'auto-sync', 'groups', 'default', 'config'), { recursive: true });
    await fs.mkdir(path.join(profile, '.dawn'), { recursive: true });
    await fs.writeFile(path.join(profile, 'profile.json'), JSON.stringify({ schemaVersion: 4, profile: { id: 'dawn-fabric-26-3', name: 'Dawn Fabric 26.3', minecraftVersion: '26.3', loader: { kind: 'Fabric', version: '0.19.5' }, settings: { autoSyncMembership: { kind: 'Member', groupId: 'default' } } } }));
    await fs.writeFile(path.join(profile, 'dawn-managed-client-mods.json'), JSON.stringify({ schemaVersion: 1, mods: [{ fileName: 'dawn-client.jar' }] }));
    await fs.writeFile(path.join(game, 'mods', 'dawn-client.jar'), 'x');
    await fs.writeFile(path.join(game, 'mods', 'fabric-api.jar'), 'x');
    await fs.writeFile(path.join(game, 'options.txt'), 'fov:0.5');
    await fs.writeFile(path.join(root, 'auto-sync', 'groups', 'default', 'options.txt'), 'fov:0.9');
    await fs.writeFile(path.join(root, 'auto-sync', 'groups', 'default', 'config', 'sodium-options.json'), '{}');
    const found = await instanceFromFolder(root);
    assert.equal(found.length, 1);
    assert.deepEqual([found[0].source, found[0].name, found[0].versionId, found[0].loader, found[0].mods], ['dawn', 'Dawn Fabric 26.3', '26.3', 'fabric', 1]);
    const dest = path.join(root, 'out');
    await copyInstance(found[0], dest);
    assert.deepEqual((await fs.readdir(path.join(dest, 'mods'))).sort(), ['fabric-api.jar']);
    // the profile's own options win over the synced ones
    assert.equal(await fs.readFile(path.join(dest, 'options.txt'), 'utf8'), 'fov:0.5');
    assert.ok(await fs.stat(path.join(dest, 'config', 'sodium-options.json')));
    await fs.rm(root, { recursive: true, force: true });
  });

  it("copies a Feather version: the shared .minecraft without its mods, Feather's own mods for the version", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'feather-'));
    const mc = path.join(root, 'mc');
    await fs.mkdir(path.join(mc, 'mods'), { recursive: true });
    await fs.mkdir(path.join(mc, 'saves', 'World'), { recursive: true });
    await fs.writeFile(path.join(mc, 'mods', 'official-only.jar'), 'x');
    await fs.mkdir(path.join(root, 'user-mods', '1.21.4-fabric'), { recursive: true });
    await fs.writeFile(path.join(root, 'user-mods', '1.21.4-fabric', 'xaero.jar'), 'x');
    await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({ mcPath: mc }));
    const found = (await instanceFromFolder(root)).filter((i) => i.source === 'feather');
    assert.deepEqual(found.map((i) => [i.name, i.versionId, i.loader, i.mods]), [['Feather 1.21.4', '1.21.4', 'fabric', 1]]);
    const dest = path.join(root, 'out');
    await copyInstance(found[0], dest);
    assert.deepEqual(await fs.readdir(path.join(dest, 'mods')), ['xaero.jar']);
    assert.ok(await fs.stat(path.join(dest, 'saves', 'World')));
    await fs.rm(root, { recursive: true, force: true });
  });

  it('leaves out links that lead nowhere or back, keeps files already there, and still fails on real errors', { skip: process.platform === 'win32' }, async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dead-links-'));
    const game = path.join(root, 'game');
    await fs.mkdir(path.join(game, 'resourcepacks'), { recursive: true });
    await fs.mkdir(path.join(game, 'config'));
    await fs.writeFile(path.join(game, 'resourcepacks', 'good.zip'), 'x');
    await fs.writeFile(path.join(game, 'config', 'a.json'), 'theirs');
    await fs.symlink('/Volumes/unplugged/pack.zip', path.join(game, 'resourcepacks', 'dead.zip'));
    await fs.symlink(game, path.join(game, 'config', 'loop'));
    await fs.symlink('self', path.join(game, 'config', 'self'));
    await fs.symlink('/Volumes/unplugged/shaders', path.join(game, 'shaderpacks'));
    const extra = path.join(root, 'extra');
    await fs.mkdir(extra);
    await fs.writeFile(path.join(extra, 'more.jar'), 'x');
    const inst = { source: 'prism', name: 'Dead', gameDir: game, versionId: '1.21.4', loader: 'vanilla', mods: 0, extra: [{ from: extra, to: 'mods' }] } as unknown as Parameters<typeof copyInstance>[0];
    const dest = path.join(root, 'out');
    await fs.mkdir(path.join(dest, 'config'), { recursive: true });
    await fs.writeFile(path.join(dest, 'config', 'a.json'), 'mine');
    await copyInstance(inst, dest);
    assert.deepEqual(await fs.readdir(path.join(dest, 'resourcepacks')), ['good.zip']);
    assert.equal(await fs.readFile(path.join(dest, 'config', 'a.json'), 'utf8'), 'mine');
    assert.deepEqual(await fs.readdir(path.join(dest, 'mods')), ['more.jar']);
    await assert.rejects(fs.lstat(path.join(dest, 'shaderpacks')));
    if (process.getuid?.() !== 0) {
      await fs.chmod(path.join(game, 'resourcepacks', 'good.zip'), 0);
      await assert.rejects(copyInstance(inst, path.join(root, 'out2')), { code: 'EACCES' });
    }
    await fs.rm(root, { recursive: true, force: true });
  });

  it('copies the files of a linked folder, so deleting a world in the new profile leaves the original', async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'linked-'));
    const real = path.join(root, 'shared-saves');
    await fs.mkdir(path.join(real, 'World'), { recursive: true });
    await fs.writeFile(path.join(real, 'World', 'level.dat'), 'x');
    const game = path.join(root, 'game');
    await fs.mkdir(game);
    if (!(await fs.symlink(real, path.join(game, 'saves'), 'junction').then(() => true, () => false))) return t.skip('no links here');
    const dest = path.join(root, 'out');
    await copyInstance({ source: 'prism', name: 'Linked', gameDir: game, versionId: '1.21.4', loader: 'vanilla', mods: 0 } as unknown as Parameters<typeof copyInstance>[0], dest);
    assert.equal((await fs.lstat(path.join(dest, 'saves'))).isSymbolicLink(), false);
    await fs.rm(path.join(dest, 'saves', 'World'), { recursive: true });
    assert.ok(await fs.stat(path.join(real, 'World', 'level.dat')));
    await fs.rm(root, { recursive: true, force: true });
  });
});
