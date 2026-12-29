import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

/** A servers.dat as the game writes it: an uncompressed root compound with a `servers` list. */
function serversDat(...servers: [name: string, ip: string][]): Buffer {
  const str = (v: string) => { const b = Buffer.from(v); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
  const tag = (type: number, name: string, payload: Buffer) => Buffer.concat([Buffer.from([type]), str(name), payload]);
  const count = Buffer.alloc(4);
  count.writeInt32BE(servers.length);
  const entries = servers.map(([name, ip]) => Buffer.concat([tag(8, 'name', str(name)), tag(8, 'ip', str(ip)), Buffer.from([0])]));
  const list = Buffer.concat([Buffer.from([servers.length ? 10 : 0]), count, ...entries]);
  return tag(10, '', Buffer.concat([tag(9, 'servers', list), Buffer.from([0])]));
}

/** Two fresh profile folders and an empty shared folder (the module keeps the first test's root). */
async function twoProfiles() {
  process.env.SLASHCLIENT_HOME ??= await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-sync-'));
  const sync = await import('../src/main/sync.js');
  const { paths } = await import('../src/main/paths.js');
  const shared = path.join(paths.root, 'shared');
  await fs.rm(shared, { recursive: true, force: true });
  const dir = await fs.mkdtemp(path.join(paths.root, 'p-'));
  const a = path.join(dir, 'a');
  const b = path.join(dir, 'b');
  await fs.mkdir(a, { recursive: true });
  await fs.mkdir(b, { recursive: true });
  // a game writes its files well after the launch; here they would follow within one tick of Linux's file clock
  const settled = <T extends unknown[], R>(fn: (...args: T) => Promise<R>) => async (...args: T): Promise<R> => {
    const result = await fn(...args);
    await new Promise((resolve) => setTimeout(resolve, 15));
    return result;
  };
  return { ...sync, pullShared: settled(sync.pullShared), pushShared: settled(sync.pushShared), a, b, shared };
}

describe('shared game settings', () => {
  it('passes options and the server list from one profile to another', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-sync-'));
    // paths are resolved when the module loads, so point it at a temp folder first
    process.env.SLASHCLIENT_HOME = root;
    const { pullShared, pushShared } = await import('../src/main/sync.js');
    const a = path.join(root, 'instances', 'a');
    const b = path.join(root, 'instances', 'b');
    await fs.mkdir(a, { recursive: true });
    await fs.mkdir(b, { recursive: true });

    // nothing shared yet: the first profile keeps its own files
    assert.deepEqual(await pullShared(a), []);
    await fs.writeFile(path.join(a, 'options.txt'), 'fov:0.5\nkey_key.jump:key.keyboard.space\n');
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net']));
    await pushShared(a);

    // the second profile starts with them
    assert.deepEqual((await pullShared(b)).sort(), ['options.txt', 'servers.dat']);
    assert.equal(await fs.readFile(path.join(b, 'options.txt'), 'utf8'), 'fov:0.5\nkey_key.jump:key.keyboard.space\n');
    await new Promise((resolve) => setTimeout(resolve, 15));

    // and changes made there come back to the first one; what the second one does not know stays
    await fs.writeFile(path.join(b, 'options.txt'), 'fov:1.0\n');
    await pushShared(b);
    await pullShared(a);
    assert.equal(await fs.readFile(path.join(a, 'options.txt'), 'utf8'), 'fov:1.0\nkey_key.jump:key.keyboard.space\n');
  });

  it("keeps a mod's key bindings when a profile without that mod is played", async () => {
    const { mergeOptions } = await import('../src/main/sync.js');
    const withMod = 'fov:0.5\nkey_key.slashclient-hud.zoom:key.keyboard.c\nkey_key.jump:key.keyboard.space\n';
    // a vanilla profile wrote its options: it knows nothing of the mod's key
    const vanilla = 'fov:0.7\nkey_key.jump:key.keyboard.j\n';
    const shared = mergeOptions(withMod, vanilla);
    assert.equal(shared, 'fov:0.7\nkey_key.jump:key.keyboard.j\nkey_key.slashclient-hud.zoom:key.keyboard.c\n');
    // the modded profile changes its key: that wins next time
    assert.match(mergeOptions(shared, 'key_key.slashclient-hud.zoom:key.keyboard.z\n'), /zoom:key\.keyboard\.z/);
  });

  it("keeps each profile's own resource packs on when another profile is played", async () => {
    const { pullShared, pushShared, a, b, shared } = await twoProfiles();
    await fs.writeFile(path.join(a, 'options.txt'), 'fov:0.5\nresourcePacks:["vanilla","file/Faithful.zip"]\nincompatibleResourcePacks:[]\n');
    await pushShared(a);
    // the shared settings carry no packs: they are files of profile A
    assert.doesNotMatch(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), /resourcePacks/);
    // B has no Faithful: its game drops it and writes its own list as it closes
    await pullShared(b);
    assert.equal(await fs.readFile(path.join(b, 'options.txt'), 'utf8'), 'fov:0.5\n');
    await fs.writeFile(path.join(b, 'options.txt'), 'fov:0.9\nresourcePacks:["vanilla"]\n');
    await pushShared(b);
    // A starts again with its pack on, and with the field of view B changed
    await pullShared(a);
    assert.equal(await fs.readFile(path.join(a, 'options.txt'), 'utf8'), 'fov:0.9\nresourcePacks:["vanilla","file/Faithful.zip"]\nincompatibleResourcePacks:[]\n');
  });

  it('a shared copy from an older launcher does not turn packs off either', async () => {
    const { pullShared, a, shared } = await twoProfiles();
    await fs.mkdir(shared, { recursive: true });
    await fs.writeFile(path.join(shared, 'options.txt'), 'fov:0.5\nresourcePacks:["vanilla"]\n');
    await fs.writeFile(path.join(a, 'options.txt'), 'resourcePacks:["vanilla","file/Moja.zip"]\n');
    await pullShared(a);
    assert.match(await fs.readFile(path.join(a, 'options.txt'), 'utf8'), /resourcePacks:\["vanilla","file\/Moja\.zip"\]/);
  });

  it('never empties the shared server list with a broken or empty file', async () => {
    const { pullShared, pushShared, readServerList, a, b, shared } = await twoProfiles();
    const good = serversDat(['Hypixel', 'mc.hypixel.net'], ['SkyUp', 'skyup.pl']);
    await fs.writeFile(path.join(a, 'servers.dat'), good);
    await pushShared(a);

    // the game crashed while writing: a 0-byte file, then one cut in half
    await fs.writeFile(path.join(b, 'servers.dat'), '');
    await pushShared(b);
    await fs.writeFile(path.join(b, 'servers.dat'), good.subarray(0, 20));
    await pushShared(b);
    // a list that lost every server does not wipe the others' either
    await fs.writeFile(path.join(b, 'servers.dat'), serversDat());
    await pushShared(b);
    assert.deepEqual(await fs.readFile(path.join(shared, 'servers.dat')), good);

    // and the shared list goes back into the profile that lost it
    assert.ok((await pullShared(b)).includes('servers.dat'));
    assert.equal(readServerList(await fs.readFile(path.join(b, 'servers.dat')))?.entries.length, 2);
  });

  it('keeps the previous shared list as a backup when it changes', async () => {
    const { pushShared, a, shared } = await twoProfiles();
    const first = serversDat(['Hypixel', 'mc.hypixel.net']);
    await fs.writeFile(path.join(a, 'servers.dat'), first);
    await pushShared(a);
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['SkyUp', 'skyup.pl']));
    await pushShared(a);
    assert.deepEqual(await fs.readFile(path.join(shared, 'servers.dat.bak')), first);
  });

  it('keeps the servers added in two synced profiles played at the same time', async () => {
    const { pullShared, pushShared, readServerList, a, b, shared } = await twoProfiles();
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net']));
    await pushShared(a);
    await pullShared(b);
    const startedB = Date.now() - 1000;
    // a closes first with a new server; b, started before that, closes with another one
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net'], ['SkyUp', 'skyup.pl']));
    await pushShared(a, Date.now() - 2000);
    await fs.writeFile(path.join(b, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net'], ['Wynn', 'play.wynncraft.com']));
    await pushShared(b, startedB);
    const list = readServerList(await fs.readFile(path.join(shared, 'servers.dat')));
    assert.deepEqual(list?.entries.map((e) => e.ip), ['mc.hypixel.net', 'play.wynncraft.com', 'skyup.pl']);
  });

  it('keeps the servers of two games that close at the same moment', async () => {
    const { pullShared, pushShared, readServerList, a, b, shared } = await twoProfiles();
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net']));
    await pushShared(a);
    await pullShared(b);
    const started = Date.now() - 1000;
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net'], ['SkyUp', 'skyup.pl']));
    await fs.writeFile(path.join(b, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net'], ['Wynn', 'play.wynncraft.com']));
    await Promise.all([pushShared(a, started), pushShared(b, started)]);
    const list = readServerList(await fs.readFile(path.join(shared, 'servers.dat')));
    assert.deepEqual(list?.entries.map((e) => e.ip).sort(), ['mc.hypixel.net', 'play.wynncraft.com', 'skyup.pl']);
  });

  it("keeps a profile's own servers and hotbars when it turns sync on", async () => {
    const { pullShared, pushShared, readServerList, a, b, shared } = await twoProfiles();
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net']));
    await pushShared(a);
    // b was played on its own for a long time (from before the shared list existed)
    const own = serversDat(['Modpack', 'pack.example.net']);
    const hotbar = Buffer.from([10, 0, 0, 0]);
    await fs.writeFile(path.join(b, 'servers.dat'), own);
    await fs.writeFile(path.join(b, 'hotbar.nbt'), hotbar);
    const old = new Date(Date.now() - 86_400_000);
    await fs.utimes(path.join(b, 'servers.dat'), old, old);
    await fs.writeFile(path.join(shared, 'hotbar.nbt'), Buffer.from([10, 0, 1, 0x78, 0]));
    await pullShared(b);
    const ips = () => fs.readFile(path.join(b, 'servers.dat')).then((d) => readServerList(d)?.entries.map((e) => e.ip));
    assert.deepEqual(await ips(), ['mc.hypixel.net', 'pack.example.net']);
    assert.deepEqual(await fs.readFile(path.join(b, 'servers.dat.bak')), own);
    assert.deepEqual(await fs.readFile(path.join(b, 'hotbar.nbt.bak')), hotbar);
    // from then on a server deleted in another profile goes away here too
    await pushShared(b);
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Modpack', 'pack.example.net']));
    await pushShared(a);
    await pullShared(b);
    assert.deepEqual(await ips(), ['pack.example.net']);
  });

  it('a game closing with files it never changed leaves the newer ones another game shared', async () => {
    const { pullShared, pushShared, readServerList, a, b, shared } = await twoProfiles();
    const before = Buffer.from([10, 0, 0, 0]);
    const saved = Buffer.from([10, 0, 1, 0x78, 0]);
    await fs.writeFile(path.join(a, 'hotbar.nbt'), before);
    await fs.writeFile(path.join(a, 'options.txt'), 'fov:0.0\n');
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net']));
    await pushShared(a);
    const started = Date.now();
    await pullShared(a);
    await pullShared(b);
    // both run: a saves its hotbars and closes, then b closes, having only added a server
    await fs.writeFile(path.join(a, 'hotbar.nbt'), saved);
    await fs.writeFile(path.join(a, 'options.txt'), 'fov:0.5\n');
    await fs.writeFile(path.join(a, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net'], ['SkyUp', 'skyup.pl']));
    await pushShared(a, started);
    await fs.writeFile(path.join(b, 'servers.dat'), serversDat(['Hypixel', 'mc.hypixel.net'], ['Wynn', 'play.wynncraft.com']));
    await pushShared(b, started);
    assert.deepEqual(await fs.readFile(path.join(shared, 'hotbar.nbt')), saved);
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.5\n');
    assert.deepEqual(readServerList(await fs.readFile(path.join(shared, 'servers.dat')))?.entries.map((e) => e.ip).sort(), ['mc.hypixel.net', 'play.wynncraft.com', 'skyup.pl']);
  });

  it('skips a hotbar file that is not NBT', async () => {
    const { pushShared, a, shared } = await twoProfiles();
    await fs.writeFile(path.join(a, 'hotbar.nbt'), 'garbage');
    await pushShared(a);
    await assert.rejects(fs.stat(path.join(shared, 'hotbar.nbt')));
  });

  it('keeps a set of its own for the accounts picked, started from the common one', async () => {
    const { pullShared, pushShared, sharedDirFor, a, b, shared } = await twoProfiles();
    assert.equal(sharedDirFor('main', ['alt']), shared);
    assert.equal(sharedDirFor(undefined, ['alt']), shared);
    const alt = sharedDirFor('alt', ['alt']);
    assert.equal(alt, path.join(shared, 'accounts', 'alt'));
    // the common set, written by a game of another account
    await fs.writeFile(path.join(a, 'options.txt'), 'fov:0.5\n');
    await pushShared(a);
    // the alt's first game starts from it, and what it changes stays the alt's
    await pullShared(b, alt);
    assert.equal(await fs.readFile(path.join(b, 'options.txt'), 'utf8'), 'fov:0.5\n');
    await fs.writeFile(path.join(b, 'options.txt'), 'fov:1.0\n');
    await pushShared(b, undefined, alt);
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.5\n');
    await pullShared(a, alt);
    assert.equal(await fs.readFile(path.join(a, 'options.txt'), 'utf8'), 'fov:1.0\n');
  });
});

/** options.txt of a game: its version and settings, then its keys. */
const optionsText = (...lines: string[]) => lines.join('\n') + '\n';
const optionOf = (text: string, key: string) => text.match(new RegExp(`^${key}:(.*)$`, 'm'))?.[1];

describe('shared options between game versions', () => {
  const modern = optionsText('version:5023', 'ao:false', 'vignette:false', 'fov:0.5', 'key_key.jump:key.keyboard.r', 'key_key.friends:key.keyboard.o');
  const old = optionsText('version:1343', 'ao:2', 'fov:0.0', 'key_key.jump:57', 'key_key.attack:-100', 'key_key.oldmod:30:NONE');

  it('keeps the newer version when a somewhat older game closes, so the newer one does not convert its settings again', async () => {
    const { mergeOptions } = await import('../src/main/sync.js');
    const shared = mergeOptions(modern, optionsText('version:4189', 'fov:1.0', 'key_key.jump:key.keyboard.space'));
    assert.equal(optionOf(shared, 'version'), '5023');
    assert.equal(optionOf(shared, 'fov'), '1.0');
    assert.equal(optionOf(shared, 'vignette'), 'false');
    assert.equal(optionOf(shared, 'key_key.jump'), 'key.keyboard.space');
    // and a file stamped with the older version already is right again from the profile's own
    assert.equal(optionOf(mergeOptions(modern, shared.replace('5023', '4189')), 'version'), '5023');
    assert.equal(shared.match(/^version:/gm)!.length, 1);
  });

  it('never mixes 1.12.2\'s key numbers with key names, in either direction', async () => {
    const { mergeOptions, pullShared, pushShared, writesKeyNumbers, a, b, shared } = await twoProfiles();
    const read = (dir: string) => fs.readFile(path.join(dir, 'options.txt'), 'utf8');
    await fs.writeFile(path.join(a, 'options.txt'), modern);
    await pushShared(a);
    // the old game: its own keys and version, the settings it can read from the others
    await fs.writeFile(path.join(b, 'options.txt'), old);
    await pullShared(b, undefined, true);
    let text = await read(b);
    assert.deepEqual(text.match(/^key_.*/gm)!.sort(), ['key_key.attack:-100', 'key_key.jump:57', 'key_key.oldmod:30:NONE']);
    assert.equal(optionOf(text, 'version'), '1343');
    assert.equal(optionOf(text, 'fov'), '0.5');
    // it closes: the names, the newer version and a setting it writes another way stay for the others
    await fs.writeFile(path.join(b, 'options.txt'), old.replace('57', '19'));
    await pushShared(b);
    text = await read(shared);
    assert.deepEqual(text.match(/^key_.*/gm)!.sort(), ['key_key.friends:key.keyboard.o', 'key_key.jump:key.keyboard.r']);
    assert.equal(optionOf(text, 'version'), '5023');
    assert.equal(optionOf(text, 'ao'), 'false');
    assert.equal(optionOf(text, 'fov'), '0.0');
    // a new profile on the old version, without a file yet: no names it cannot read
    await fs.rm(path.join(b, 'options.txt'));
    await pullShared(b, undefined, true);
    assert.doesNotMatch(await read(b), /^key_/m);
    // shared settings only an old game made: a newer game turns the numbers into names by the version they came with
    assert.equal(mergeOptions('', old), old);
    assert.equal(optionOf(mergeOptions('renderDistance:4\n', old), 'version'), '1343');
    // and takes their place in the shared set as it closes
    text = mergeOptions(old, modern);
    assert.doesNotMatch(text, /^key_[^:]*:-?\d/m);
    assert.equal(optionOf(text, 'version'), '5023');
    for (const id of ['1.12.2', '1.8.9', '1.7.10', '1.0', 'b1.7.3', '16w20a', '17w13a']) assert.equal(writesKeyNumbers(id), true, id);
    for (const id of ['1.13', '1.21.4', '1.20.1', '26.3', '26.3-snapshot-1', '18w20a', '17w47a']) assert.equal(writesKeyNumbers(id), false, id);
  });

  it('repairs a file that already mixes them', async () => {
    const { mergeOptions } = await import('../src/main/sync.js');
    const mixed = optionsText('version:1343', 'fov:0.0', 'key_key.jump:57', 'key_key.friends:key.keyboard.o');
    const healed = mergeOptions(modern, mixed);
    assert.equal(optionOf(healed, 'key_key.jump'), 'key.keyboard.r');
    assert.equal(optionOf(healed, 'version'), '5023');
    // nothing better on the profile's side: the names left, never with a version from before there were any
    const alone = mergeOptions('', mixed);
    assert.deepEqual(alone.match(/^key_.*/gm), ['key_key.friends:key.keyboard.o']);
    assert.equal(optionOf(alone, 'version'), '1519');
    // the old game takes its numbers out of it
    assert.deepEqual(mergeOptions('', mixed, [], true).match(/^key_.*/gm), ['key_key.jump:57']);
  });
});

describe('settings changed in a game the launcher did not see close', () => {
  const at = (file: string, ms: number) => fs.utimes(file, new Date(ms), new Date(ms));
  const mark = (dir: string) => path.join(dir, '.slashclient', 'playing.json');
  const there = (file: string) => fs.access(file).then(() => true, () => false);

  /** A launch with the launcher closed before the game: the mark is left, and the game writes its options at `ms`. */
  async function outlived(dir: string, shared: string, options: string, ms: number, pid = 0) {
    const { pullShared, markPlaying } = await import('../src/main/sync.js');
    await pullShared(dir, shared);
    await markPlaying(dir, { dir: shared, startedAt: ms - 1000, pid });
    await at(path.join(dir, '.slashclient', 'synced'), ms - 1000);
    await fs.writeFile(path.join(dir, 'options.txt'), options);
    await at(path.join(dir, 'options.txt'), ms);
  }

  it('reach the shared set at the next launch, and the set of the account played as', async () => {
    const { pullShared, pushShared, pushLeftover, seedShared, sharedDirFor, a, b, shared } = await twoProfiles();
    await fs.writeFile(path.join(a, 'options.txt'), 'fov:0.0\n');
    await pushShared(a);
    await at(path.join(shared, 'options.txt'), Date.now() - 60_000);
    const alt = sharedDirFor('alt', ['alt']);
    // copied before the game started; Linux and macOS date a copy now, Windows keeps the original's time
    await seedShared(alt);
    await at(path.join(alt, 'options.txt'), Date.now() - 60_000);
    await outlived(a, alt, 'fov:0.5\n', Date.now() - 30_000);
    await pushLeftover(a);
    await pullShared(b, alt);
    assert.equal(await fs.readFile(path.join(b, 'options.txt'), 'utf8'), 'fov:0.5\n');
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.0\n');
    // the game is gone: nothing waits any more
    assert.equal(await there(mark(a)), false);
  });

  it('do not undo what another game shared later, whichever of two is first, nor push settings nobody changed', async () => {
    const { pullShared, pushLeftover, markPlaying, a, b, shared } = await twoProfiles();
    const now = Date.now();
    await outlived(a, shared, 'fov:0.1\n', now - 30_000);
    await outlived(b, shared, 'fov:0.9\n', now - 20_000);
    await pushLeftover(b);
    await pushLeftover(a);
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.9\n');
    // a launch after which the game wrote nothing
    await pullShared(a, shared);
    await markPlaying(a, { dir: shared, startedAt: now });
    await at(path.join(a, '.slashclient', 'synced'), now + 5000);
    await fs.writeFile(path.join(shared, 'options.txt'), 'fov:0.7\n');
    await at(path.join(shared, 'options.txt'), now - 60_000);
    await pushLeftover(a);
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.7\n');
  });

  it('are taken from a game still running too, which keeps its mark; a closed game and a copied profile leave none', async () => {
    const { pushShared, pushLeftover, a, b, shared } = await twoProfiles();
    // this test's own process stands for the game
    await outlived(a, shared, 'fov:0.3\n', Date.now() - 30_000, process.pid);
    await pushLeftover(a);
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.3\n');
    assert.equal(await there(mark(a)), true);
    await fs.cp(a, b, { recursive: true });
    await fs.writeFile(path.join(b, 'options.txt'), 'fov:0.8\n');
    await pushLeftover(b);
    assert.equal(await fs.readFile(path.join(shared, 'options.txt'), 'utf8'), 'fov:0.3\n');
    await pushShared(a, Date.now(), shared);
    assert.equal(await there(mark(a)), false);
  });

  it('are pushed before the launch reads or changes any settings', () => {
    const main = readFileSync('src/main/main.ts', 'utf8');
    const start = main.slice(main.indexOf('async function startGame('));
    const order = ['await pushLeftovers();', 'await applyPerfPreset(', 'await pullShared(', 'markPlaying('].map((s) => start.indexOf(s));
    assert.ok(order.every((n) => n > 0), String(order));
    assert.deepEqual(order, [...order].sort((x, y) => x - y));
  });
});

describe('shared settings and the preset for slower computers', () => {
  it('leaves the preset in its own profile, and the others\' graphics out of it', async () => {
    const { applyPerfPreset } = await import('../src/main/perfPreset.js');
    const { pullShared, pushShared, a, b } = await twoProfiles();
    const option = async (dir: string, key: string) => optionOf(await fs.readFile(path.join(dir, 'options.txt'), 'utf8'), key);
    /** A launch and the game closing, in the launcher's order. */
    const play = async (dir: string, preset: 'off' | 'lighter', change = (text: string) => text) => {
      await applyPerfPreset(dir, preset, undefined);
      await pullShared(dir);
      const file = path.join(dir, 'options.txt');
      await fs.writeFile(file, change(await fs.readFile(file, 'utf8')));
      await pushShared(dir);
    };
    await fs.writeFile(path.join(a, 'options.txt'), 'version:5023\nrenderDistance:16\nparticles:0\nfov:0.0\n');
    await play(a, 'off');
    await play(b, 'lighter', (text) => text.replace('fov:0.0', 'fov:0.5').replace('renderDistance:6', 'renderDistance:7'));
    assert.equal(await option(b, 'particles'), '2');
    await play(a, 'off', (text) => text.replace('renderDistance:16', 'renderDistance:20'));
    assert.equal(await option(a, 'renderDistance'), '20');
    assert.equal(await option(a, 'particles'), '0');
    assert.equal(await option(a, 'fov'), '0.5');
    // the next launch keeps what the player changed on top of the preset
    await play(b, 'lighter');
    assert.equal(await option(b, 'renderDistance'), '7');
    // switched off: the settings everyone has now, not those from the day it was switched on
    await play(b, 'off');
    assert.equal(await option(b, 'renderDistance'), '20');
    assert.equal(await option(b, 'particles'), '0');
    await play(a, 'off');
    assert.equal(await option(a, 'renderDistance'), '20');
  });
});
