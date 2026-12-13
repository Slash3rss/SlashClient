import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

describe('the list of profiles is never lost', () => {
  it('keeps an unreadable list aside, takes the last good copy, and finds profiles on disk again', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-store-'));
    // paths are resolved when the module loads, so point it at a temp folder first
    process.env.SLASHCLIENT_HOME = root;
    const store = await import('../src/main/store.js');
    const config = path.join(root, 'config');
    const file = path.join(config, 'launcher.json');

    // two saves: the second keeps the first as the backup
    const first = await store.loadStore();
    const modded = store.newProfile({ id: 'mod-profile', name: 'Mody', versionId: '1.21.4', loader: 'fabric' });
    first.profiles = [modded];
    await store.saveStore(first);
    first.profiles[0].name = 'Mody 2';
    await store.saveStore(first);
    assert.equal(JSON.parse(await fs.readFile(`${file}.bak`, 'utf8')).profiles[0].name, 'Mody');

    // the list broken (a half-written or locked file): the backup comes back, the broken file is kept
    await fs.writeFile(file, '{ "profiles": [ broken');
    const back = await store.loadStore();
    assert.equal(back.profiles[0].id, 'mod-profile');
    assert.ok((await fs.readdir(config)).some((n) => n.startsWith('launcher.json.broken-')));
    assert.equal(store.storeRecovered, false, 'no instances folder yet');

    // a profile's folder with a game but no entry on the list: found again, from the same folder,
    // with the version and loader of its last game
    const lost = path.join(root, 'instances', 'lost-one');
    await fs.mkdir(path.join(lost, 'mods'), { recursive: true });
    await fs.mkdir(path.join(lost, 'logs'), { recursive: true });
    await fs.writeFile(path.join(lost, 'logs', 'latest.log'), '[12:00:00] [main/INFO]: Loading Minecraft 1.21.4 with Fabric Loader 0.16.10\n');
    // an empty folder is no profile
    await fs.mkdir(path.join(root, 'instances', 'empty'), { recursive: true });
    await fs.mkdir(path.join(root, 'instances', 'mod-profile', 'mods'), { recursive: true });
    const found = await store.orphanProfiles(back.profiles);
    assert.deepEqual(found.map((p) => [p.id, p.versionId, p.loader, p.loaderVersion]), [['lost-one', '1.21.4', 'fabric', '0.16.10']]);
    assert.equal(store.profileGameDir(found[0]), lost);

    await fs.rm(root, { recursive: true, force: true });
  });

  it('keeps the Minecraft token encrypted on disk and still reads a plain one from before', async () => {
    process.env.SLASHCLIENT_HOME ??= await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-store-'));
    const store = await import('../src/main/store.js');
    const { paths } = await import('../src/main/paths.js');
    const file = path.join(paths.config, 'launcher.json');
    const msa = { id: 'a1', type: 'msa' as const, name: 'Steve', uuid: 'u', xuid: '1', accessToken: 'eyJhbGciOi.payload.sig', expiresAt: 123, refreshToken: 'b64:cg==' };
    const data = await store.loadStore();
    data.accounts = [msa];
    await store.saveStore(data);
    const onDisk = JSON.parse(await fs.readFile(file, 'utf8')).accounts[0];
    assert.notEqual(onDisk.accessToken, msa.accessToken);
    assert.match(onDisk.accessToken, /^(enc|b64):/);
    // an older launcher, which takes that text for the token, sees it expired and renews it with the refresh token
    assert.equal(onDisk.expiresAt, 0);
    assert.equal(onDisk.refreshToken, msa.refreshToken);
    // in memory it stays usable, and comes back from disk as it was
    assert.equal(data.accounts[0].type === 'msa' && data.accounts[0].accessToken, msa.accessToken);
    assert.deepEqual((await store.loadStore()).accounts, [msa]);
    // launcher.json of an older version: the plain token is read as it is
    await fs.writeFile(file, JSON.stringify({ ...data, accounts: [msa] }));
    assert.deepEqual((await store.loadStore()).accounts, [msa]);
    // encrypted by a keychain this start has not got: renewed at the next use, never sent as garbage
    await fs.writeFile(file, JSON.stringify({ ...data, accounts: [{ ...msa, accessToken: 'enc:AAAA', tokenExpiresAt: 999 }] }));
    const locked = (await store.loadStore()).accounts[0];
    assert.equal(locked.type === 'msa' && locked.accessToken, '');
    assert.equal(locked.type === 'msa' && locked.expiresAt, 0);
  });

  it('keeps an unreadable list as it is and saves nothing over it, but sets a broken one aside', async () => {
    process.env.SLASHCLIENT_HOME ??= await fs.mkdtemp(path.join(os.tmpdir(), 'slashclient-store-'));
    const store = await import('../src/main/store.js');
    const { paths } = await import('../src/main/paths.js');
    const file = path.join(paths.config, 'launcher.json');
    const data = await store.loadStore();
    data.profiles = [store.newProfile({ id: 'kept', name: 'Kept' })];
    await store.saveStore(data);
    await store.saveStore(data);
    const brokenFiles = async () => (await fs.readdir(paths.config)).filter((n) => n.includes('.broken-')).length;
    const before = await brokenFiles();

    // a file that cannot be read at all (here a folder in its place, as a lock would): left alone, the
    // backup is used, and saves do nothing until the next start
    await fs.rm(file);
    await fs.mkdir(file);
    const readOnly = await store.loadStore();
    assert.equal(store.storeReadOnly, true);
    assert.equal(readOnly.profiles[0].id, 'kept');
    readOnly.profiles = [];
    await store.saveStore(readOnly);
    assert.ok((await fs.stat(file)).isDirectory());
    assert.equal(JSON.parse(await fs.readFile(`${file}.bak`, 'utf8')).profiles[0].id, 'kept');
    assert.equal(await brokenFiles(), before);

    // bad content is set aside, and saving works again
    await fs.rm(file, { recursive: true });
    await fs.writeFile(file, '{ "profiles": [ broken');
    await store.loadStore();
    assert.equal(store.storeReadOnly, false);
    assert.equal(await brokenFiles(), before + 1);
    // read, but not a list of profiles: set aside too, so two saves cannot replace it and its .bak
    await fs.writeFile(file, '{ "accounts": 5 }');
    await store.loadStore();
    assert.equal(await brokenFiles(), before + 2);
  });
});
