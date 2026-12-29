import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { runSource } from './helpers';
import { lookup, setLang } from '../src/shared/i18n';
import { bundleState, clearDir, pickMacZip, swapScript, unpackApp, unpackRelease } from '../src/main/macUpdate';

const FILES = [
  { url: 'SlashClient-0.9.2-mac.zip', sha512: 'intel' },
  { url: 'SlashClient-0.9.2-arm64-mac.zip', sha512: 'arm' },
  { url: 'SlashClient-0.9.2.dmg', sha512: 'dmg' },
  { url: 'SlashClient-0.9.2-arm64.dmg', sha512: 'dmg-arm' },
];

describe('macOS updates', () => {
  it('clears the old update folder, moving it aside when it cannot be removed', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-clear-'));
    const dir = path.join(root, 'update');
    await fs.mkdir(path.join(dir, 'app', 'SlashClient.next', 'Contents', 'Resources'), { recursive: true });
    await fs.writeFile(path.join(dir, 'app', 'SlashClient.next', 'Contents', 'Resources', 'a.asar'), 'x');
    await clearDir(dir);
    await assert.rejects(fs.stat(dir));
    await clearDir(dir); // nothing there: fine
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      // a folder whose files cannot be removed (as when macOS holds the bundle): moved out of the way
      const stuck = path.join(dir, 'app', 'locked');
      await fs.mkdir(stuck, { recursive: true });
      await fs.writeFile(path.join(stuck, 'f'), 'x');
      await fs.chmod(stuck, 0o555);
      await clearDir(dir);
      await assert.rejects(fs.stat(dir));
      const aside = (await fs.readdir(root)).find((n) => n.startsWith('update.old-'));
      assert.ok(aside);
      await fs.chmod(path.join(root, aside!, 'app', 'locked'), 0o755);
    }
    await fs.rm(root, { recursive: true, force: true });
  });

  it('downloads the zip for this Mac’s processor', () => {
    assert.equal(pickMacZip(FILES, 'arm64')?.sha512, 'arm');
    assert.equal(pickMacZip(FILES, 'x64')?.sha512, 'intel');
    assert.equal(pickMacZip([{ url: 'SlashClient.dmg', sha512: 'x' }], 'x64'), undefined);
  });

  it('replaces itself only from a place it may write to', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-macup-'));
    const exe = path.join(root, 'SlashClient.app', 'Contents', 'MacOS', 'SlashClient');
    await fs.mkdir(path.dirname(exe), { recursive: true });
    assert.deepEqual(await bundleState(exe), { bundle: path.join(root, 'SlashClient.app') });
    // opened from the disk image, or from the read-only copy macOS makes of a fresh download
    // (the reason, so the launcher can offer moving it to Applications)
    assert.deepEqual(await bundleState('/private/var/folders/x/AppTranslocation/1/d/SlashClient.app/Contents/MacOS/SlashClient'), { problem: 'translocated' });
    assert.deepEqual(await bundleState('/Volumes/SlashClient/SlashClient.app/Contents/MacOS/SlashClient'), { problem: 'disk-image' });
    assert.deepEqual(await bundleState('/usr/bin/node'), { problem: 'not-packaged' });
    await fs.rm(root, { recursive: true });
  });

  it('unpacks the app under a name that is not an app yet, with its links and permissions', { skip: process.platform === 'win32' }, async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-unpack-'));
    const app = path.join(root, 'src', 'SlashClient.app', 'Contents');
    await fs.mkdir(path.join(app, 'MacOS'), { recursive: true });
    await fs.writeFile(path.join(app, 'MacOS', 'SlashClient'), '#!/bin/sh\n', { mode: 0o755 });
    await fs.mkdir(path.join(app, 'Frameworks', 'X.framework', 'Versions', 'A'), { recursive: true });
    await fs.writeFile(path.join(app, 'Frameworks', 'X.framework', 'Versions', 'A', 'X'), 'lib');
    await fs.symlink('A', path.join(app, 'Frameworks', 'X.framework', 'Versions', 'Current'));
    const zip = path.join(root, 'update.zip');
    execFileSync('/usr/bin/zip', ['-qry', zip, 'SlashClient.app'], { cwd: path.join(root, 'src') });
    assert.equal(await unpackApp(zip, path.join(root, 'out')), 'SlashClient.next');
    const out = path.join(root, 'out', 'SlashClient.next', 'Contents');
    assert.equal(await fs.readlink(path.join(out, 'Frameworks', 'X.framework', 'Versions', 'Current')), 'A');
    assert.equal((await fs.stat(path.join(out, 'MacOS', 'SlashClient'))).mode & 0o777, 0o755);
    assert.equal(await fs.readFile(path.join(out, 'Frameworks', 'X.framework', 'Versions', 'Current', 'X'), 'utf8'), 'lib');
    await fs.rm(root, { recursive: true });
  });

  it('makes the links last: one before the folder it points to, or where files under it made a folder', { skip: process.platform === 'win32' }, async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-unpack-'));
    const versions = path.join(root, 'src', 'SlashClient.app', 'Contents', 'Frameworks', 'X.framework', 'Versions');
    await fs.mkdir(path.join(versions, 'A'), { recursive: true });
    await fs.writeFile(path.join(versions, 'A', 'X'), 'lib');
    await fs.symlink('A', path.join(versions, 'Current'));
    // zip keeps the order given: the link first, then a file through it, then the folder it points to
    const v = 'SlashClient.app/Contents/Frameworks/X.framework/Versions';
    const zip = path.join(root, 'update.zip');
    execFileSync('/usr/bin/zip', ['-qy', zip, `${v}/Current`, `${v}/Current/X`, `${v}/A`, `${v}/A/X`], { cwd: path.join(root, 'src') });
    assert.equal(await unpackApp(zip, path.join(root, 'out')), 'SlashClient.next');
    const out = path.join(root, 'out', 'SlashClient.next', 'Contents', 'Frameworks', 'X.framework', 'Versions');
    assert.equal(await fs.readlink(path.join(out, 'Current')), 'A');
    assert.equal(await fs.readFile(path.join(out, 'Current', 'X'), 'utf8'), 'lib');
    // and the system's ditto (macOS) gives the same app under the same name
    if (process.platform === 'darwin') assert.equal(await unpackRelease(zip, path.join(root, 'out2')), 'SlashClient.next');
    await fs.rm(root, { recursive: true });
  });

  it('puts the new app in place once the launcher has quit', { skip: process.platform === 'win32' }, async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-swap-'));
    const current = path.join(root, "Slash'Client.app");
    const next = path.join(root, 'update', 'SlashClient.app');
    await fs.mkdir(current, { recursive: true });
    await fs.writeFile(path.join(current, 'version'), 'old');
    await fs.mkdir(next, { recursive: true });
    await fs.writeFile(path.join(next, 'version'), 'new');
    const opened = path.join(root, 'opened');
    // a process that has already ended stands for the launcher; "open" only notes what it would open
    const done = Number(execFileSync('/bin/sh', ['-c', 'true & echo $!']).toString());
    execFileSync('/bin/sh', ['-c', swapScript(done, current, next, `echo > '${opened}'; true`)]);
    assert.equal(await fs.readFile(path.join(current, 'version'), 'utf8'), 'new');
    await assert.rejects(fs.access(`${current}.old`));
    await fs.access(opened);
    await fs.rm(root, { recursive: true });
  });
});

describe('macOS updates that go wrong', { skip: process.platform === 'win32' }, () => {
  /** The real script with an `mv` in front of the system's that copies half of the app and fails, on its `failing`th call. */
  async function swapWithBrokenMv(failing: number) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slash-swap-'));
    const current = path.join(root, 'SlashClient.app');
    const next = path.join(root, 'update', 'SlashClient.next');
    for (const [dir, text] of [[current, 'old'], [next, 'new']]) {
      await fs.mkdir(dir, { recursive: true });
      for (const f of ['a', 'version']) await fs.writeFile(path.join(dir, f), text);
    }
    const bin = path.join(root, 'bin');
    await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'mv'), `#!/bin/sh
echo x >> '${root}/calls'
if [ $(wc -l < '${root}/calls') -eq ${failing} ]; then mkdir -p "$2"; cp "$1/a" "$2/a"; exit 1; fi
exec /bin/mv "$@"
`, { mode: 0o755 });
    const done = Number(execFileSync('/bin/sh', ['-c', 'true & echo $!']).toString());
    execFileSync('/bin/sh', ['-c', swapScript(done, current, next, `echo > '${root}/opened'; true`)], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, stdio: 'ignore' });
    const left = await Promise.all(['a', 'version'].map((f) => fs.readFile(path.join(current, f), 'utf8').catch(() => 'missing')));
    await fs.access(path.join(root, 'opened'));
    await fs.rm(root, { recursive: true });
    return left;
  }

  it('the old app comes back whole when moving the new one in stops halfway', async () => {
    assert.deepEqual(await swapWithBrokenMv(2), ['old', 'old']);
  });

  it('the old app is not touched when it cannot be moved aside', async () => {
    assert.deepEqual(await swapWithBrokenMv(1), ['old', 'old']);
  });
});

describe('the macOS update in the running launcher', () => {
  const launcher = () => {
    const swaps: unknown[][] = [];
    let quits = 0;
    const scope: Record<string, any> = {
      MANUAL: true, macLast: undefined, macReady: undefined, macDownloading: false, macSwapped: false, rollbackTarget: undefined, status: {}, fail: false,
      set: (s: object) => { scope.status = s; }, macLog: () => {}, checkForUpdates: () => {}, pickMacZip: (f: unknown[]) => f[0], app: { quit: () => quits++ },
      bundleState: async () => ({ bundle: '/Applications/SlashClient.app' }),
      downloadMacUpdate: async (_feed: string, version: string) => { if (scope.fail) throw new Error('offline'); return `/update/${version}`; },
      startMacSwap: (...args: unknown[]) => swaps.push(args),
    };
    const run = runSource('src/main/updates.ts', ['async function macDownload(', 'function macSwap(', 'export function installUpdate('], scope, ['macDownload', 'macSwap', 'installUpdate']);
    return { scope, swaps, quits: () => quits, ...run } as { scope: Record<string, any>; swaps: unknown[][]; quits: () => number } & Record<'macDownload' | 'macSwap' | 'installUpdate', (...args: any[]) => any>;
  };
  const files = [{ url: 'x.zip', sha512: '' }];

  it('a newer version whose download failed can be tried again, and the deleted older one is not installed', async () => {
    const l = launcher();
    await l.macDownload('feed', '1.0.1', files);
    assert.equal(l.scope.status.state, 'ready');
    l.scope.fail = true;
    await l.macDownload('feed', '1.0.2', files);
    assert.equal(l.scope.status.reason, 'failed');
    l.macSwap(false);
    assert.deepEqual(l.swaps, []);
    l.scope.fail = false;
    await l.macDownload('feed', '1.0.2', files);
    assert.deepEqual(l.scope.macReady, { current: '/Applications/SlashClient.app', next: '/update/1.0.2' });
  });

  it('quitting installs a downloaded update without opening it; "restart" installs it once', async () => {
    const quit = launcher();
    quit.macSwap(false);
    assert.deepEqual(quit.swaps, []);
    await quit.macDownload('feed', '1.0.1', files);
    quit.macSwap(false);
    assert.deepEqual(quit.swaps, [['/Applications/SlashClient.app', '/update/1.0.1', false]]);
    const restart = launcher();
    await restart.macDownload('feed', '1.0.1', files);
    restart.installUpdate();
    restart.macSwap(false); // will-quit
    assert.deepEqual(restart.swaps, [['/Applications/SlashClient.app', '/update/1.0.1', true]]);
    assert.equal(restart.quits(), 1);
  });
});

describe('update and content errors in English', () => {
  it('has an English text for every error the updaters and the content bin show', () => {
    const files = ['src/main/macUpdate.ts', 'src/main/winUpdate.ts', 'src/main/contentBin.ts'];
    const keys = new Set<string>(['Najpierw zamknij grę tego profilu.']);
    for (const f of files) {
      const code = readFileSync(f, 'utf8');
      for (const m of code.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]);
      // a Polish message thrown as is would reach English players untranslated
      const bare = [...code.matchAll(/new Error\((['`])([^'`]*)\1/g)].map((m) => m[2]).filter((s) => /[ąćęłńóśźż]|\\u0[01]/i.test(s));
      assert.deepEqual(bare, [], f);
    }
    setLang('en');
    const missing = [...keys].filter((k) => !lookup(k));
    setLang('pl');
    assert.deepEqual(missing, []);
  });
});
