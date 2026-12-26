import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { DEFAULTS } from '../src/home/content.ts';
import { compareBeta, createDownloads, releaseNews } from '../src/downloads.ts';

const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-downloads-'));
let base = '';
let app: ReturnType<typeof createApp>;
/** Whether a release has the launcher for Android. */
let android = true;
const seen: { url: string; auth: string | null }[] = [];

/** GitHub as a private repository would answer: the release list, then a signed link per file. */
const fakeGitHub = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  const auth = new Headers(init?.headers).get('authorization');
  seen.push({ url, auth });
  // the signed link of latest.yml, as the server downloads it
  if (url === 'https://objects.githubusercontent.com/signed/5') return new Response('version: 0.6.0\npath: SlashClient-Setup-0.6.0.exe\n');
  // the beta's
  if (url === 'https://objects.githubusercontent.com/signed/20') return new Response('version: 0.5.1-beta.2\npath: SlashClient-Setup-0.5.1-beta.2.exe\n');
  if (url === 'https://objects.githubusercontent.com/signed/41') return new Response('version: 0.3\nversionCode: 3\npath: SlashClient-0.3-arm64.apk\n');
  if (auth !== 'Bearer sekret') return new Response('{"message":"Not Found"}', { status: 404 });
  if (url.endsWith('/releases/latest')) {
    const asset = (name: string, id: number) => ({ name, url: `https://api.github.com/repos/x/y/releases/assets/${id}`, browser_download_url: `https://github.com/x/y/releases/download/v0.5.0/${name}` });
    return Response.json({ tag_name: 'v0.5.0', body: '<!-- nowosc: Nowość: jesienne liście | #kosmetyki -->\n<!-- news: New: autumn leaves -->\n## SlashClient 0.5.0', html_url: 'https://github.com/x/y/releases/tag/v0.5.0', assets: [asset('SlashClient-Setup-0.5.0.exe', 1), asset('SlashClient-0.5.0-arm64.dmg', 2), asset('SlashClient-0.5.0.dmg', 3), asset('SlashClient-0.5.0-arm64.dmg.blockmap', 4), asset('latest.yml', 5), asset('SlashClient-0.5.0-win-app.zip', 6), asset('win-update-0.5.0.json', 7)] });
  }
  // every release, a beta's (a pre-release) and a draft too, for the beta channel
  if (url.endsWith('/releases?per_page=100&page=1')) {
    const asset = (name: string, id: number) => ({ name, url: `https://api.github.com/repos/x/y/releases/assets/${id}`, browser_download_url: '' });
    return Response.json([
      { tag_name: 'v0.6.0-beta.1', draft: true, assets: [asset('latest.yml', 30)] },
      { tag_name: 'v0.5.1-beta.1', prerelease: true, assets: [asset('latest.yml', 22), asset('SlashClient-0.5.1-beta.1-win.zip', 23)] },
      { tag_name: 'v0.5.1-beta.2', prerelease: true, assets: [asset('latest.yml', 20), asset('SlashClient-0.5.1-beta.2-win.zip', 21)] },
      { tag_name: 'v0.5.0', assets: [asset('latest.yml', 5), asset('latest-linux.yml', 24)] },
      { tag_name: 'v0.4.9', draft: true, assets: [asset('SlashClient-0.4.9.AppImage', 8)] },
      // an older release, which still has a Linux build
      { tag_name: 'v0.4.0', assets: [asset('SlashClient-0.4.0.AppImage', 9)] },
      // releases without the phone launcher since the one that has it
      ...Array.from({ length: 20 }, (_, i) => ({ tag_name: `v0.3.${40 - i}`, assets: [] })),
      ...(android ? [{ tag_name: 'v0.3.1', assets: [asset('SlashClient-0.3-arm64.apk', 40), asset('latest-android.yml', 41)] }] : []),
    ]);
  }
  const id = /assets\/(\d+)$/.exec(url)?.[1];
  if (id) return new Response(null, { status: 302, headers: { Location: `https://objects.githubusercontent.com/signed/${id}` } });
  return new Response('', { status: 500 });
}) as typeof fetch;

before(async () => {
  app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: false, oauth: {}, fetchImpl: fakeGitHub, releasesRepo: 'x/y', releasesToken: 'sekret', webDir: path.resolve(import.meta.dirname, '../web') });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('downloads', () => {
  it('sends each system to its installer through a signed link, the token stays on the server', async () => {
    for (const [os, id] of [['windows', 1], ['mac', 2], ['mac-intel', 3]] as const) {
      const res = await fetch(`${base}/pobierz/${os}`, { redirect: 'manual' });
      assert.equal(res.status, 302, os);
      assert.equal(res.headers.get('location'), `https://objects.githubusercontent.com/signed/${id}`);
    }
    // the release list is asked for once and kept
    assert.equal(seen.filter((s) => s.url.endsWith('/releases/latest')).length, 1);
  });

  it('is the launcher\'s update feed: the yml from here, the files as signed links', async () => {
    const yml = await fetch(`${base}/aktualizacje/latest.yml`);
    assert.equal(yml.status, 200);
    assert.match(await yml.text(), /version: 0\.6\.0/);
    const exe = await fetch(`${base}/aktualizacje/SlashClient-Setup-0.5.0.exe`, { redirect: 'manual' });
    assert.equal(exe.headers.get('location'), 'https://objects.githubusercontent.com/signed/1');
    assert.equal((await fetch(`${base}/aktualizacje/latest-mac.yml`)).status, 404);
    // Windows updates in place: the release's description and its zips come the same way
    for (const [name, id] of [['win-update-0.5.0.json', 7], ['SlashClient-0.5.0-win-app.zip', 6]] as const) {
      assert.equal((await fetch(`${base}/aktualizacje/${name}`, { redirect: 'manual' })).headers.get('location'), `https://objects.githubusercontent.com/signed/${id}`);
    }
    assert.equal((await fetch(`${base}/aktualizacje/..%2Fsecret`, { redirect: 'manual' })).status, 404);
    // the same under English names
    assert.match(await (await fetch(`${base}/updates/latest.yml`)).text(), /version: 0\.6\.0/);
    assert.equal((await fetch(`${base}/download/windows`, { redirect: 'manual' })).headers.get('location'), 'https://objects.githubusercontent.com/signed/1');
  });

  it('has a beta channel: the newest release, a beta or not, never a draft; the stable feed and the site never see it', async () => {
    const beta = await fetch(`${base}/aktualizacje/beta/latest.yml`);
    assert.equal(beta.status, 200);
    assert.match(await beta.text(), /version: 0\.5\.1-beta\.2/);
    assert.equal((await fetch(`${base}/aktualizacje/beta/SlashClient-0.5.1-beta.2-win.zip`, { redirect: 'manual' })).headers.get('location'), 'https://objects.githubusercontent.com/signed/21');
    // a file the newest beta has not got: from the newest release that has it
    assert.equal((await fetch(`${base}/aktualizacje/beta/SlashClient-0.5.1-beta.1-win.zip`, { redirect: 'manual' })).headers.get('location'), 'https://objects.githubusercontent.com/signed/23');
    assert.match(await (await fetch(`${base}/aktualizacje/latest.yml`)).text(), /version: 0\.6\.0/);
    // switched off in the admin panel: the beta channel is the stable one
    app.settings.set({ 'feature.betaUpdates': false }, 'test');
    try {
      assert.match(await (await fetch(`${base}/aktualizacje/beta/latest.yml`)).text(), /version: 0\.6\.0/);
    } finally {
      app.settings.set({ 'feature.betaUpdates': null }, 'test');
    }
  });

  it('orders betas as semver does', () => {
    const sorted = ['0.9.57', '0.9.56', '0.9.57-beta.10', '0.9.57-beta.2', '0.9.57-alpha.1', 'x'].sort(compareBeta);
    assert.deepEqual(sorted, ['x', '0.9.56', '0.9.57-alpha.1', '0.9.57-beta.2', '0.9.57-beta.10', '0.9.57']);
  });

  it('falls back to the newest release that has the system\'s installer, and knows only real systems', async () => {
    // the latest release has no Linux file yet: the newest published one that has it (not a draft)
    const linux = await fetch(`${base}/pobierz/linux`, { redirect: 'manual' });
    assert.equal(linux.status, 302);
    assert.equal(linux.headers.get('location'), 'https://objects.githubusercontent.com/signed/9');
    assert.equal((await fetch(`${base}/pobierz/amiga`, { redirect: 'manual' })).status, 404);
    // Linux on ARM has a build of its own (none in these releases yet)
    const arm = await fetch(`${base}/pobierz/linux-arm`, { redirect: 'manual' });
    assert.equal(arm.status, 404);
    // the site's own page for a browser, naming the system, with the other systems' downloads
    const page = await arm.text();
    assert.match(arm.headers.get('content-type') ?? '', /text\/html/);
    assert.match(page, /Linux \(ARM\)/);
    assert.match(page, /#pobierz/);
  });

  it('has the launcher for Android from whichever release brought it, for the site and for the phones\' updates', async () => {
    for (const [at, id] of [['pobierz/android', 40], ['download/android', 40], ['aktualizacje/SlashClient-0.3-arm64.apk', 40]] as const) {
      assert.equal((await fetch(`${base}/${at}`, { redirect: 'manual' })).headers.get('location'), `https://objects.githubusercontent.com/signed/${id}`, at);
    }
    assert.match(await (await fetch(`${base}/aktualizacje/latest-android.yml`)).text(), /versionCode: 3/);
    // no release has it yet: the site's own page, and the home page asks the feed, which has nothing
    android = false;
    const none = createApp({ dbFile: path.join(dir, 'none.db'), publicUrl: 'http://localhost', allowDevLogin: false, oauth: {}, fetchImpl: fakeGitHub, releasesRepo: 'x/y', releasesToken: 'sekret' });
    try {
      await new Promise<void>((r) => none.server.listen(0, '127.0.0.1', r));
      const at = `http://127.0.0.1:${(none.server.address() as AddressInfo).port}`;
      assert.equal((await fetch(`${at}/aktualizacje/latest-android.yml`)).status, 404);
      // the home page's question whether there is one
      assert.equal((await fetch(`${at}/aktualizacje/latest-android.yml?strona`)).status, 204);
      const page = await fetch(`${at}/pobierz/android`);
      assert.equal(page.status, 404);
      assert.match(await page.text(), /Android/);
    } finally {
      android = true;
      await none.close();
    }
  });

  it('puts the newest release badge on the home page, in each language', async () => {
    const pl = await (await fetch(`${base}/`, { headers: { 'Accept-Language': 'pl' } })).text();
    assert.match(pl, /<a class="pill" href="#kosmetyki"><span class="dot"><\/span> Nowość: jesienne liście /);
    const en = await (await fetch(`${base}/en`)).text();
    // without a link of its own: to the release's notes in the site's changelog (GitHub's page is a 404 for a private repository)
    assert.match(en, /<a class="pill" href="\/changelog#0.5.0"[^>]*><span class="dot"><\/span> New: autumn leaves /);
  });

  it('has no badge when the home page editor hides it, also with a release that has one', async () => {
    const hidden = createApp({ webDir: path.resolve(import.meta.dirname, '../web'), dbFile: path.join(dir, 'pill.db'), publicUrl: 'http://localhost', allowDevLogin: true, adminHandles: ['Szef'], oauth: {}, fetchImpl: fakeGitHub, releasesRepo: 'x/y', releasesToken: 'sekret' });
    try {
      await new Promise<void>((r) => hidden.server.listen(0, '127.0.0.1', r));
      const at = `http://127.0.0.1:${(hidden.server.address() as AddressInfo).port}`;
      const post = async (url: string, body: unknown, token = '') => (await fetch(at + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) })).json() as Promise<any>;
      const { token } = await post('/v1/auth/dev', { name: 'Szef' });
      const content = structuredClone(DEFAULTS.pl);
      content.hero.pillShow = false;
      await post('/v1/admin/home/pl/publish', { content }, token);
      const page = await (await fetch(`${at}/`, { headers: { 'Accept-Language': 'pl' } })).text();
      assert.match(page, /<h1/);
      assert.doesNotMatch(page, /class="pill"/);
    } finally {
      await hidden.close();
    }
  });
});

describe('the launcher for Android from its own repository', () => {
  const yml = (v: string) => `version: ${v}\nversionCode: ${v.split('.')[1]}\npath: SlashClient-${v}-arm64.apk\nsize: 1\nsha256: ab\n`;
  /** A release with the phone launcher `v` in `repo`, its files at plain links (a public repository). */
  const release = (repo: string, v: string, extra = {}) => ({ tag_name: `v${v}`, ...extra, assets: [`SlashClient-${v}-arm64.apk`, 'latest-android.yml'].map((name) => ({ name, url: '', browser_download_url: `https://github.com/${repo}/${v}/${name}` })) });
  const old = release('x/y', '0.3');
  /** The server's downloads with these answers of the phone launcher's repository (a number: that error). */
  function make(answer: { now: unknown[] | number }, repo = { now: 'x/droid' }) {
    const asked: string[] = [];
    const downloads = createDownloads({ repo: 'x/y', androidRepo: () => repo.now, fetchImpl: (async (input: string) => {
      asked.push(input);
      if (input.startsWith('https://github.com/')) return new Response(yml(input.split('/')[5]));
      if (input.includes('/repos/x/droid/')) return typeof answer.now === 'number' ? new Response('{}', { status: answer.now }) : Response.json(answer.now);
      if (input.includes('/repos/x/y/')) return Response.json(input.endsWith('/latest') ? { tag_name: 'v0.9.0', assets: [] } : [old]);
      return new Response('[]');
    }) as typeof fetch });
    return { downloads, asked };
  }
  const apk = (repo: string, v: string) => `https://github.com/${repo}/${v}/SlashClient-${v}-arm64.apk`;

  it('takes the APK and latest-android.yml from its newest release, not from a draft or a beta', async () => {
    const { downloads, asked } = make({ now: [release('x/droid', '0.7', { draft: true }), release('x/droid', '0.6', { prerelease: true }), release('x/droid', '0.5'), release('x/droid', '0.4')] });
    assert.equal(await downloads.link('android'), apk('x/droid', '0.5'));
    assert.equal(await downloads.fileText('latest-android.yml'), yml('0.5'));
    assert.equal(await downloads.fileLink('SlashClient-0.5-arm64.apk'), apk('x/droid', '0.5'));
    // a phone that read the feed just before a release still gets its file, also from the old place
    assert.equal(await downloads.fileLink('SlashClient-0.4-arm64.apk'), apk('x/droid', '0.4'));
    assert.equal(await downloads.fileLink('SlashClient-0.3-arm64.apk'), apk('x/y', '0.3'));
    assert.equal(asked.filter((u) => u.includes('/repos/x/droid/')).length, 1);
  });

  it('looks in the launcher\'s releases when it has no release, or no repository is set', async () => {
    for (const { downloads } of [make({ now: [] }), make({ now: [{ tag_name: 'v0.5', assets: [] }] }), make({ now: [release('x/droid', '0.5')] }, { now: '' })]) {
      assert.equal(await downloads.link('android'), apk('x/y', '0.3'));
      assert.equal(await downloads.fileText('latest-android.yml'), yml('0.3'));
    }
  });

  it('follows the repository set in the admin panel at once', async () => {
    const repo = { now: '' };
    const { downloads } = make({ now: [release('x/droid', '0.5')] }, repo);
    assert.equal(await downloads.fileText('latest-android.yml'), yml('0.3'));
    repo.now = 'x/droid';
    assert.equal(await downloads.fileText('latest-android.yml'), yml('0.5'));
  });

  it('never asks it for the computer\'s files', async () => {
    const { downloads, asked } = make({ now: [release('x/droid', '0.5')] });
    await downloads.link('windows');
    await downloads.fileText('latest.yml');
    assert.ok(!asked.some((u) => u.includes('/repos/x/droid/')));
  });

  it('outlives GitHub\'s errors: the old place at first, what it had later, and asks again after a minute', async (t) => {
    t.mock.method(console, 'error', () => {});
    t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
    const answer: { now: unknown[] | number } = { now: 500 };
    const { downloads, asked } = make(answer);
    assert.equal(await downloads.link('android'), apk('x/y', '0.3'));
    assert.equal(await downloads.link('android'), apk('x/y', '0.3'));
    assert.equal(asked.filter((u) => u.includes('/repos/x/droid/')).length, 1);
    answer.now = [release('x/droid', '0.5')];
    t.mock.timers.tick(61_000);
    assert.equal(await downloads.link('android'), apk('x/droid', '0.5'));
    answer.now = 500;
    t.mock.timers.tick(6 * 60_000);
    assert.equal(await downloads.link('android'), apk('x/droid', '0.5'));
    // made private or deleted: its links would not work any more
    answer.now = 404;
    t.mock.timers.tick(61_000);
    assert.equal(await downloads.link('android'), apk('x/y', '0.3'));
  });

  it('has its name in the admin panel, only as owner/name', () => {
    assert.equal(app.settings.str('downloads.androidRepo'), 'Slash3rss/SlashClient-android');
    for (const bad of ['SlashClient-android', 'https://github.com/x/y', 'x/y/z', '../x']) assert.throws(() => app.settings.set({ 'downloads.androidRepo': bad }, 'test'), /setting_invalid/, bad);
    app.settings.set({ 'downloads.androidRepo': '' }, 'test');
    assert.equal(app.settings.str('downloads.androidRepo'), '');
    app.settings.set({ 'downloads.androidRepo': null }, 'test');
  });
});

describe('release badge', () => {
  it('reads the badge lines of the release notes, and nothing when there are none', () => {
    const page = 'https://github.com/x/y/releases/tag/v1';
    assert.deepEqual(releaseNews('<!-- nowość: Nowość: pupile | #kosmetyki -->\n<!--news:New: pets-->\n## x', page),
      { pl: { text: 'Nowość: pupile', href: '#kosmetyki' }, en: { text: 'New: pets', href: page } });
    // a link that is not a place on the site or a web page is not used
    assert.equal(releaseNews('<!-- nowosc: X | javascript:alert(1) -->', page).pl?.href, page);
    assert.deepEqual(releaseNews('## SlashClient 0.9.29\n- fix'), {});
    assert.deepEqual(releaseNews(undefined), {});
    assert.equal(releaseNews(`<!-- nowosc: ${'a'.repeat(200)} -->`).pl?.text.length, 80);
  });
});

describe('when GitHub is slow or down', () => {
  it('asks once for many visitors, gives up after a while and keeps the last answer', async (t) => {
    let calls = 0, down = false;
    const d = createDownloads({ repo: 'x/y', fetchImpl: (async (_url: string, init?: RequestInit) => {
      calls++;
      assert.ok(init?.signal, 'every request has a time limit');
      await new Promise((r) => setImmediate(r));
      if (down) throw new Error('timeout');
      return Response.json({ tag_name: 'v0.5.0', body: '<!-- nowosc: Nowość: coś -->', assets: [{ name: 'SlashClient-Setup-0.5.0.exe', url: 'u', browser_download_url: 'https://github.com/x' }] });
    }) as never });
    await Promise.all(Array.from({ length: 10 }, () => d.news()));
    assert.equal(calls, 1);
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6 * 60_000 });
    t.mock.method(console, 'error', () => undefined);
    down = true;
    const [first] = await Promise.all(Array.from({ length: 10 }, () => d.link('windows')));
    assert.equal(first, 'https://github.com/x');
    assert.equal(calls, 2);
    // asked again after a minute, not on every visit
    await d.link('windows');
    assert.equal(calls, 2);
    t.mock.timers.tick(61_000);
    await d.link('windows');
    assert.equal(calls, 3);
  });

  it('keeps the last latest.yml also when only its signed link cannot be had', async (t) => {
    let down = false;
    const d = createDownloads({ repo: 'x/y', token: 'klucz', fetchImpl: (async (url: string) => {
      if (url.endsWith('/latest')) return Response.json({ tag_name: 'v0.5.0', assets: [{ name: 'latest.yml', url: 'https://api/plik', browser_download_url: 'x' }] });
      if (down) throw new Error('timeout');
      return url === 'https://api/plik' ? new Response(null, { status: 302, headers: { location: 'https://podpisany' } }) : new Response('version: 0.5.0');
    }) as never });
    assert.equal(await d.fileText('latest.yml'), 'version: 0.5.0');
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6 * 60_000 });
    t.mock.method(console, 'error', () => undefined);
    down = true;
    assert.equal(await d.fileText('latest.yml'), 'version: 0.5.0');
  });
});
