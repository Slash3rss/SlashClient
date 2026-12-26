import AdmZip from 'adm-zip';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { addModsArgs, fitsForge, fitsQuilt, forgeModArgs, hasFabricApi, hudJarFor, hudVersions, prepareHud, readHudJar, stageJar, writeLauncherInfo } from '../src/main/hud';
import { decodeHud, encodeHud, exportHud, importHud } from '../src/main/hudShare';
// @ts-expect-error build.mjs's own helper, plain JavaScript without types
import { oldestLoaders } from '../scripts/hud-loaders.mjs';
// @ts-expect-error build.mjs's own helper, plain JavaScript without types
import { packHud } from '../scripts/hud-pack.mjs';
import { hudRuns, hudVersionsFor, newerLoaderNeeded, NO_HUD } from '../src/shared/hudLoaders';
import { setLang } from '../src/shared/i18n';

setLang('pl');

/** A mod jar with just a fabric.mod.json. */
function fabricJar(id: string): Buffer {
  const zip = new AdmZip();
  zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id, version: '1.0.0' })));
  return zip.toBuffer();
}

async function setup() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-hud-'));
  const bundle = path.join(root, 'bundle');
  const game = path.join(root, 'game');
  await fs.mkdir(bundle);
  await fs.mkdir(path.join(game, 'mods'), { recursive: true });
  await fs.writeFile(path.join(bundle, 'slashclient-hud-26.3.jar'), fabricJar('slashclient-hud'));
  return { root, bundle, game, mods: path.join(game, 'mods') };
}

describe('SlashClient HUD', () => {
  it('knows its versions from the bundled jars', async () => {
    const { root, bundle } = await setup();
    assert.deepEqual(await hudVersions(bundle), { fabric: ['26.3'], neoforge: [], forge: [] });
    // the loader in a jar's name is not part of the game version
    for (const f of ['slashclient-hud-neoforge-26.2.jar', 'slashclient-hud-forge-1.20.1.jar', 'slashclient-hud-other-26.2.jar', 'readme.txt']) await fs.writeFile(path.join(bundle, f), 'x');
    assert.deepEqual(await hudVersions(bundle), { fabric: ['26.3'], neoforge: ['26.2'], forge: ['1.20.1'] });
    assert.deepEqual(await hudVersions(path.join(root, 'none')), { fabric: [], neoforge: [], forge: [] });
    await fs.rm(root, { recursive: true });
  });

  it('injects the HUD, and Fabric API only when the profile has none', async () => {
    const { root, bundle, game, mods } = await setup();
    const cacheDir = path.join(root, 'cache');
    // an old launcher put the HUD into mods/: it goes, the player's mods stay
    await fs.writeFile(path.join(mods, 'slashclient-hud-26.2.jar'), 'old');
    await fs.writeFile(path.join(mods, 'fabric-api-0.162.0.jar'), fabricJar('fabric-api'));
    const jars = await prepareHud(bundle, game, { enabled: true, loader: 'fabric', gameVersion: '26.3', cacheDir });
    assert.equal(jars.length, 1);
    assert.equal(path.dirname(jars[0]), cacheDir);
    assert.match(path.basename(jars[0]), /^slashclient-hud-26\.3-[0-9a-f]{12}\.jar$/);
    assert.deepEqual(await fs.readdir(mods), ['fabric-api-0.162.0.jar']);
    assert.equal(await hasFabricApi(game), true);
    assert.deepEqual(addModsArgs(jars), [`-Dfabric.addMods=${jars[0]}`]);
    assert.deepEqual(addModsArgs([]), []);
    await fs.rm(root, { recursive: true });
  });

  it('copies the jar out of the launcher under a name of its own, never over one a game may be running', async () => {
    const { root, bundle } = await setup();
    const cacheDir = path.join(root, 'cache');
    const source = path.join(bundle, 'slashclient-hud-26.3.jar');
    const staged = await stageJar(source, cacheDir);
    assert.match(path.basename(staged), /^slashclient-hud-26\.3-[0-9a-f]{12}\.jar$/);
    const first = (await fs.stat(staged)).mtimeMs;
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(await stageJar(source, cacheDir), staged);
    assert.equal((await fs.stat(staged)).mtimeMs, first);
    // a new build: a new file, the running game's jar is left as it was
    const before = await fs.readFile(staged);
    await fs.writeFile(source, fabricJar('slashclient-hud-v2'));
    const next = await stageJar(source, cacheDir);
    assert.notEqual(next, staged);
    assert.deepEqual(await fs.readFile(next), await fs.readFile(source));
    assert.deepEqual(await fs.readFile(staged), before);
    // old builds go once no game can still be using them (the old fixed name too)
    const legacy = path.join(cacheDir, 'slashclient-hud-26.3.jar');
    await fs.writeFile(legacy, before);
    const longAgo = new Date(Date.now() - 3 * 24 * 3_600_000);
    await fs.utimes(staged, longAgo, longAgo);
    await fs.utimes(legacy, longAgo, longAgo);
    await stageJar(source, cacheDir);
    assert.deepEqual((await fs.readdir(cacheDir)).sort(), [path.basename(next)]);
    await fs.rm(root, { recursive: true });
  });

  it('goes to Quilt too, under its own argument', async () => {
    const { root, bundle, game, mods } = await setup();
    // Quilted Fabric API stands in for Fabric API
    const qfapi = new AdmZip();
    qfapi.addFile('quilt.mod.json', Buffer.from(JSON.stringify({ schema_version: 1, quilt_loader: { id: 'quilted_fabric_api', version: '7.7.0', provides: ['fabric-api'] } })));
    await fs.writeFile(path.join(mods, 'qfapi.jar'), qfapi.toBuffer());
    const jars = await prepareHud(bundle, game, { enabled: true, loader: 'quilt', loaderVersion: '0.30.2', gameVersion: '26.3', cacheDir: path.join(root, 'cache') });
    assert.equal(jars.length, 1);
    // Quilt does not read -Dfabric.addMods
    assert.deepEqual(addModsArgs(jars, 'quilt'), [`-Dloader.addMods=${jars[0]}`]);
    await fs.rm(root, { recursive: true });
  });

  it('knows which Quilt can run it', () => {
    assert.deepEqual(['', '0.30.2', '0.31.0-beta.9', '1.0.0'].filter((v) => newerLoaderNeeded('quilt', '26.3', v, NO_HUD)), []);
    assert.deepEqual(['0.29.2', '0.30.1', '0.30.2-beta.1'].filter((v) => !newerLoaderNeeded('quilt', '26.3', v, NO_HUD)), []);
    const fabric = ['1.20.1', '26.3', '26.4', '26.4.1'];
    const all = { fabric, neoforge: ['26.2'], forge: [] };
    assert.deepEqual(hudVersionsFor('quilt', all), ['1.20.1', '26.3']);
    assert.deepEqual(hudVersionsFor('fabric', all), fabric);
    assert.deepEqual(hudVersionsFor('vanilla', all), fabric);
    // NeoForge and Forge run only the builds made for them
    assert.deepEqual(hudVersionsFor('neoforge', all), ['26.2']);
    assert.deepEqual(hudVersionsFor('forge', all), []);
    assert.equal(hudRuns('neoforge', '26.2', '', all), true);
    assert.equal(hudRuns('neoforge', '26.3', '', all), false);
    // Quilt's own version decides too
    assert.equal(hudRuns('fabric', '26.4', '0.16.0', all), true);
    assert.equal(hudRuns('quilt', '26.3', '0.30.1', all), false);
    // a Fabric API asking for a newer Fabric Loader than Quilt passes for would stop the game
    const api = (range: string) => {
      const zip = new AdmZip();
      zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id: 'fabric-api', version: '1.0.0', depends: { fabricloader: range } })));
      return zip.toBuffer();
    };
    assert.equal(fitsQuilt(api('>=0.19.3')), true);
    assert.equal(fitsQuilt(api('>=0.20.0')), false);
  });

  it('stays out when switched off, on other loaders and on versions it does not support', async () => {
    for (const opts of [
      { enabled: false, loader: 'fabric', gameVersion: '26.3' },
      { enabled: true, loader: 'neoforge', gameVersion: '26.3' },
      { enabled: true, loader: 'fabric', gameVersion: '1.21.4' },
      { enabled: true, loader: 'quilt', loaderVersion: '0.30.1', gameVersion: '26.3' },
    ]) {
      const { root, bundle, game, mods } = await setup();
      await fs.writeFile(path.join(mods, 'slashclient-hud-26.3.jar'), 'x');
      await fs.writeFile(path.join(mods, 'sodium.jar'), 'keep');
      assert.equal(await hudJarFor(bundle, opts), undefined);
      assert.deepEqual(await prepareHud(bundle, game, { ...opts, cacheDir: path.join(root, 'cache') }), []);
      assert.deepEqual(await fs.readdir(mods), ['sodium.jar']);
      await fs.rm(root, { recursive: true });
    }
  });
});

describe('SlashClient HUD on NeoForge and Forge', () => {
  /** Our mod's jar for one of them: which loader versions it takes. */
  const forgeJar = (loader: string, range: string) => {
    const zip = new AdmZip();
    zip.addFile(`META-INF/${loader === 'forge' ? '' : 'neoforge.'}mods.toml`, Buffer.from(
      `modLoader="javafml"\n[[mods]]\nmodId="slashclient_hud"\nversion="1.0.0"\n[[dependencies.slashclient_hud]]\nmodId="${loader}"\n${loader === 'forge' ? 'mandatory=true' : 'type="required"'}\nversionRange="${range}"\n`));
    return zip.toBuffer();
  };

  for (const [loader, gameVersion, loaderVersion, range, other] of [['neoforge', '26.2', '26.2.0.95', '[26.2,26.3)', '26.3.0.119'], ['forge', '1.20.1', '47.4.32', '[47.2,48)', '47.1.3']]) {
    it(`gives a ${loader} profile its own build, without Fabric API and without touching mods/`, async () => {
      const { root, bundle, game, mods } = await setup();
      const jar = forgeJar(loader, range);
      await fs.writeFile(path.join(bundle, `slashclient-hud-${loader}-${gameVersion}.jar`), jar);
      await fs.writeFile(path.join(mods, 'jei.jar'), 'keep');
      const cacheDir = path.join(root, 'hud');
      const opts = { enabled: true, loader, loaderVersion, gameVersion, cacheDir };
      const jars = await prepareHud(bundle, game, opts);
      assert.equal(jars.length, 1);
      assert.deepEqual(await fs.readFile(jars[0]), jar);
      assert.deepEqual(await fs.readdir(mods), ['jei.jar']);
      assert.deepEqual(addModsArgs(jars, loader), []); // a Fabric argument would do nothing here

      // the older loaders find it by its Maven coordinates, resolved the way FML does it
      const { classpath, gameArgs } = forgeModArgs(jars, 'cpw.mods.bootstraplauncher.BootstrapLauncher');
      assert.deepEqual(classpath, []);
      assert.deepEqual([gameArgs[0], gameArgs[2]], ['--fml.mods', '--fml.mavenRoots']);
      const [group, artifact, version] = gameArgs[1].split(':');
      assert.equal(path.join(gameArgs[3], group, artifact, version, `${artifact}-${version}.jar`), jars[0]);
      // the newer ones on the class path
      for (const main of ['net.neoforged.fml.startup.Client', 'net.minecraftforge.bootstrap.ForgeBootstrap']) assert.deepEqual(forgeModArgs(jars, main), { classpath: jars, gameArgs: [] });
      assert.deepEqual(forgeModArgs([], 'cpw.mods.bootstraplauncher.BootstrapLauncher'), { classpath: [], gameArgs: [] });

      // switched off, another game version, a loader it was not built for, another loader: the game starts without it
      const old = { ...opts, loaderVersion: other };
      for (const o of [{ ...opts, enabled: false }, { ...opts, gameVersion: '1.19.2' }, old, { ...opts, loader: loader === 'forge' ? 'neoforge' : 'forge' }]) assert.deepEqual(await prepareHud(bundle, game, o), []);
      assert.equal(fitsForge(jar, loader, ''), true);
      await fs.rm(root, { recursive: true });
    });
  }

  it('gives back the very same jars from the packed ones', async () => {
    const { root, bundle } = await setup();
    const picture = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * i * 31) % 251));
    const jars = ['slashclient-hud-1.21.1.jar', 'slashclient-hud-26.3.jar', 'slashclient-hud-neoforge-26.3.jar'];
    for (const [i, f] of jars.entries()) {
      const zip = new AdmZip();
      zip.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\n'));
      zip.addFile('empty.txt', Buffer.alloc(0));
      zip.addFile('picture.png', picture);
      zip.addFile('Own.class', Buffer.from(`${f} `.repeat(200 + i)));
      await fs.writeFile(path.join(bundle, f), zip.toBuffer());
    }
    const packed = path.join(root, 'packed');
    await fs.mkdir(packed);
    packHud(bundle, packed);
    assert.deepEqual(await hudVersions(packed), { fabric: ['1.21.1', '26.3'], neoforge: ['26.3'], forge: [] });
    for (const f of jars) assert.deepEqual(await readHudJar(path.join(packed, f)), await fs.readFile(path.join(bundle, f)), f);
    // the picture they share is there once
    const parts = await fs.readFile(path.join(packed, 'parts.bin'));
    const shared = new AdmZip(path.join(bundle, jars[0])).getEntry('picture.png')!.getCompressedData();
    assert.ok(shared.length > 64);
    assert.equal(parts.indexOf(shared), parts.lastIndexOf(shared));
    // a damaged file is not given to the game
    parts[10] ^= 1;
    await fs.writeFile(path.join(packed, 'parts.bin'), parts);
    await assert.rejects(readHudJar(path.join(packed, jars[0])), /damaged/);
    await fs.rm(root, { recursive: true });
  });

  it('says which NeoForge or Forge a profile needs when its own is too old', async () => {
    const { root, bundle } = await setup();
    const jar = (file: string, toml: string, loader: string, range: string) => {
      const zip = new AdmZip();
      zip.addFile(toml, Buffer.from(`modLoader = "javafml"\n[[mods]]\nmodId = "slashclient_hud"\nversion = "1"\n[[dependencies.slashclient_hud]]\nmodId = "${loader}"\nmandatory = true\nversionRange = "${range}"\n`));
      return fs.writeFile(path.join(bundle, file), zip.toBuffer());
    };
    await jar('slashclient-hud-neoforge-1.21.9.jar', 'META-INF/neoforge.mods.toml', 'neoforge', '[21.9.16-beta,21.11)');
    await jar('slashclient-hud-forge-1.20.1.jar', 'META-INF/mods.toml', 'forge', '[47.1.0,)');
    await fs.writeFile(path.join(bundle, 'loaders.json'), JSON.stringify(oldestLoaders(bundle)));
    const all = await hudVersions(bundle);
    assert.deepEqual(all.oldest, { neoforge: { '1.21.9': '21.9.16-beta' }, forge: { '1.20.1': '47.1.0' } });
    assert.equal(newerLoaderNeeded('neoforge', '1.21.9', '21.9.15-beta', all), '21.9.16-beta');
    for (const v of ['21.9.16-beta', '21.9.16', '21.9.17-beta', '']) assert.equal(newerLoaderNeeded('neoforge', '1.21.9', v, all), undefined, v);
    assert.equal(hudRuns('forge', '1.20.1', '47.0.50', all), false);
    assert.equal(hudRuns('forge', '1.20.1', '47.4.0', all), true);
    await fs.rm(root, { recursive: true });
  });

  it('keeps the build a running game uses, and clears builds of the same version after two days', async () => {
    const { root } = await setup();
    const source = path.join(root, 'slashclient-hud-neoforge-26.2.jar');
    const cache = path.join(root, 'cache');
    const stage = async (text: string) => { await fs.writeFile(source, text); return stageJar(source, cache, 'neoforge'); };
    const first = await stage('first'), second = await stage('second');
    assert.notEqual(first, second);
    assert.equal(await fs.readFile(first, 'utf8'), 'first');
    const other = path.join(cache, 'slashclient-hud-neoforge', '26.2.1-0123456789ab');
    await fs.mkdir(other);
    const past = new Date(Date.now() - 3 * 24 * 3_600_000);
    for (const d of [path.dirname(first), other]) await fs.utimes(d, past, past);
    await stage('second');
    assert.deepEqual((await fs.readdir(path.join(cache, 'slashclient-hud-neoforge'))).sort(), [path.basename(path.dirname(second)), path.basename(other)].sort());
    await fs.rm(root, { recursive: true });
  });
});

describe('HUD and the launcher', () => {
  it('tells the mod where the SlashClient server is', async () => {
    const { root, game } = await setup();
    await writeLauncherInfo(game, 'https://api.slash3rss.dev');
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(game, 'config', 'slashclient-launcher.json'), 'utf8')), { socialUrl: 'https://api.slash3rss.dev' });
    // the seasonal look switched off in the launcher: the game is told so
    await writeLauncherInfo(game, 'https://api.slash3rss.dev', false);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(game, 'config', 'slashclient-launcher.json'), 'utf8')), { socialUrl: 'https://api.slash3rss.dev', seasonal: false });
    await fs.rm(root, { recursive: true });
  });
});

describe('HUD share codes', () => {
  // made by the mod itself (ShareCode.java) during the in-game test
  const fromMod = 'SCHUD1:lZRNb9swDIb_SqBTgiWDncQLlksLDOhOAwZkt7oH2qZt1ZZpSHJT5-O_T1KXwMkQNDpZovSI5GuSeyYo62pUbL1nees-2EBSY8bWWnY4ZfDO1sHXwCz6f4vMWObmY_bz45S1vCl8uXBlwNTf38I6TIlk5o0urUvVor3uR66WlkT5hvImGl2hwUCfGnqUyhd1EiWcBPqSTqQMes39WadSzYtS-5LfrFcFupOgOTW--MpVRE1pdYMM__s9s0ERChQke2_UiaxQqdsR34adzpjnmGrlDTuhQZqoP0ejq3wDg3KN4lOv4bXXmQ1Zgyzwjv8bXVZG4FpPJHQ3uTiVsvUqEdLybnR2wVbYKy2pwju6ProcUDZqQW8osNG-sFHL5lyC_gOJcf28Zw3YnmKPzPQ1aI2ysXa2b3haHdmLTbNA80IOtcLj9Az8_nVFjB_4ZLwtuZlIUo00jXrqDmqHbbrDQxw_C1XE8cthFndBsMDRw1jg4RUmcZyY0ySXJEZxvP2yngyc2pSOZqvxXf-g2pbWLDRDBNKqkNQ156zthU0JGW1Plh2RGK6fINWWX1ptrGEjiHR5upJ3dZ3IjzHhUjVDg7ZPXOJ572QzE0hpEHbQf4CpJKVK4OZpMxg7lZFmA-s56jBchvPv4eBow3fm8Whg-Qmtbf6_';

  it('reads codes made in the game', () => {
    const settings = decodeHud(fromMod);
    assert.equal((settings.modules as Record<string, { enabled: boolean }>).fps.enabled, true);
    assert.ok(Array.isArray(settings.chatTabs));
  });

  it('round-trips and refuses things that are not codes', () => {
    const json = JSON.stringify({ modules: { fps: { enabled: false, ax: 0, ay: 0, dx: 2, dy: 2 } }, chatTabs: [] });
    assert.deepEqual(decodeHud(encodeHud(json)), JSON.parse(json));
    assert.throws(() => decodeHud('hello'), /nie jest kod/);
    assert.throws(() => decodeHud('SCHUD1:@@@'), /uszkodzony/);
    assert.throws(() => decodeHud(encodeHud('[1,2]')), /uszkodzony/);
    // the game would read it as infinity and could not save its settings any more
    assert.throws(() => decodeHud(encodeHud('{"modules":{"fps":{"ax":1e40}}}')), /uszkodzony/);
  });

  it('a code does not switch on the helpers servers may ban for', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-hud-c-'));
    const saved = async () => JSON.parse(await fs.readFile(path.join(dir, 'config', 'slashclient-hud.json'), 'utf8'));
    const code = encodeHud(JSON.stringify({ modules: {}, autoClicker: true, autoTool: true, autoRefill: true, assistWarned: true, zoom: true }));
    await importHud(dir, code);
    assert.deepEqual(await saved(), { modules: {}, zoom: true });
    // the player's own stay as they are
    await fs.writeFile(path.join(dir, 'config', 'slashclient-hud.json'), JSON.stringify({ modules: {}, assistWarned: true, autoTool: true, autoClicker: false }));
    await importHud(dir, code);
    assert.deepEqual(await saved(), { modules: {}, zoom: true, assistWarned: true, autoTool: true, autoClicker: false });
    await fs.rm(dir, { recursive: true });
  });

  it('copies settings between profiles through a code', async () => {
    const a = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-hud-a-'));
    const b = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-hud-b-'));
    await assert.rejects(exportHud(a), /nie ma jeszcze ustawień/);
    await importHud(a, fromMod);
    await importHud(b, await exportHud(a));
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(b, 'config', 'slashclient-hud.json'), 'utf8')), decodeHud(fromMod));
    await fs.rm(a, { recursive: true });
    await fs.rm(b, { recursive: true });
  });
});
