import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';

const appDir = new URL('../web/app/', import.meta.url);
const { EN } = await import(String(new URL('i18n.js', appDir)));

/** Every Polish text the app shows: t('…') calls, and the lists of texts passed to t() later. */
function texts(): string[] {
  const out = new Set<string>();
  for (const file of readdirSync(appDir).filter((f) => f.endsWith('.js') && f !== 'i18n.js' && f !== 'sw.js')) {
    const s = readFileSync(new URL(file, appDir), 'utf8');
    for (const m of s.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) out.add(m[1]);
    // ERRORS in ui.js; the tabs, statuses and kinds of notifications in main.js
    if (file === 'ui.js') for (const m of s.matchAll(/^ {2}\w+: '((?:[^'\\]|\\.)*)',$/gm)) out.add(m[1]);
    if (file === 'main.js') {
      for (const m of s.matchAll(/\['\w+', 'fa-[^']*', '([^']*)'\]/g)) out.add(m[1]);
      for (const m of s.matchAll(/\['(?:online|away|busy|invisible)', '([^']*)'\]/g)) out.add(m[1]);
      for (const names of s.matchAll(/KIND_NAMES = \{(.*?)\};/g)) for (const m of names[1].matchAll(/: '([^']*)'/g)) out.add(m[1]);
    }
  }
  return [...out];
}

describe('the phone app', () => {
  it('has every text in English too', () => {
    const all = texts();
    assert.ok(all.length > 100);
    const missing = all.filter((k) => typeof EN[k] !== 'string' || !EN[k]);
    assert.deepEqual(missing, []);
    // the same {0} {1} in both
    for (const k of all) assert.deepEqual((EN[k].match(/\{\d\}/g) ?? []).sort(), (k.match(/\{\d\}/g) ?? []).sort(), k);
  });

  it('makes QR codes a phone reads (the page for computers)', async () => {
    const { qrMatrix } = await import(String(new URL('qr.js', appDir)));
    const fingerprint = (m: boolean[][]) => createHash('sha256').update(m.map((r) => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);
    // these exact codes were read back by a QR decoder (jsQR) when the encoder was written
    assert.equal(fingerprint(qrMatrix('https://client.slash3rss.dev/app/')), '3f3ff7afae4f089d');
    assert.equal(fingerprint(qrMatrix('Zażółć gęślą jaźń 🚀')), '838e807c80f09883');
    // the finder patterns in three corners, the timing line between them
    const m: boolean[][] = qrMatrix('http://localhost:8812/app/');
    const n = m.length;
    for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      for (let i = 0; i < 7; i++) assert.ok(m[y][x + i] && m[y + 6][x + i] && m[y + i][x] && m[y + i][x + 6]);
      assert.ok(m[y + 3][x + 3] && !m[y + 1][x + 1]);
    }
    for (let i = 8; i < n - 8; i++) assert.equal(m[6][i], i % 2 === 0);
    // longer texts take bigger versions, up to version 10
    assert.equal(qrMatrix('x'.repeat(200)).length, 17 + 4 * 10);
    assert.throws(() => qrMatrix('x'.repeat(300)));
  });

  it('shows a notification unless what it is about is already in front', async () => {
    const shown: string[] = [];
    let page: { url: string; focused?: boolean } | undefined;
    const on: Record<string, (e: any) => void> = {};
    const self = {
      addEventListener: (type: string, fn: (e: any) => void) => (on[type] = fn),
      clients: { matchAll: async () => (page ? [{ visibilityState: 'visible', focused: page.focused !== false, url: `https://slashclient.pl${page.url}` }] : []) },
      registration: { showNotification: async (title: string) => shown.push(title) },
    };
    vm.runInNewContext(readFileSync(new URL('sw.js', appDir), 'utf8'), { self, URL, Date, location: { origin: 'https://slashclient.pl' }, navigator: { userAgent: 'Android' } });
    const push = async (at: typeof page, url: string, tag?: string) => {
      page = at;
      shown.length = 0;
      let done: Promise<void> | undefined;
      on.push({ data: { json: () => ({ title: 'Ala', url, tag }) }, waitUntil: (p: Promise<void>) => (done = p) });
      await done;
      return shown.length === 1;
    };
    assert.equal(await push(undefined, '/app/#/chat/ala'), true);
    assert.equal(await push({ url: '/app/#/friends' }, '/app/#/chat/ala'), false);
    assert.equal(await push({ url: '/app/#/friends', focused: false }, '/app/#/chat/ala'), true);
    // the test notification shows always: its button is in the app
    assert.equal(await push({ url: '/app/#/me' }, '/app/#/me', 'test'), true);
    // another page of the site in front says nothing about a message
    assert.equal(await push({ url: '/statystyki' }, '/app/#/chat/ala'), true);
    // a report's own page shows its new reply by itself
    assert.equal(await push({ url: '/zgloszenia/7' }, '/zgloszenia/7'), false);
    assert.equal(await push({ url: '/zgloszenia/7' }, '/app/#/chat/ala'), true);
  });

  it('keeps both notification switches turned one right after the other', async () => {
    const kept = new Map([['slashclient.app.push', '{"vapid":"k"}']]);
    const before = new Map(['localStorage', 'window', 'PushManager', 'Notification', 'document', 'navigator', 'fetch'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    const sub = { toJSON: () => ({ endpoint: 'e', keys: {} }) };
    let server: Record<string, boolean> = {};
    const set = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    set('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    set('window', globalThis);
    set('PushManager', class {});
    set('Notification', { permission: 'granted' });
    set('document', { documentElement: {} });
    set('navigator', { userAgent: 'x', language: 'pl', languages: ['pl'], serviceWorker: { ready: Promise.resolve({ pushManager: { getSubscription: async () => sub } }) } });
    set('fetch', async (_url: string, init: { body: string }) => {
      const { prefs } = JSON.parse(init.body);
      await new Promise((r) => setTimeout(r, 30));
      server = prefs;
      return { ok: true, json: async () => ({}) };
    });
    try {
      const { setPref, prefs } = await import(new URL('notify.js', appDir).href);
      const dm = setPref('dm', false);
      await new Promise((r) => setTimeout(r, 10));
      await Promise.all([dm, setPref('group', false)]);
      assert.deepEqual([server.dm, server.group, server.clan], [false, false, true]);
      assert.deepEqual([prefs().dm, prefs().group], [false, false]);
    } finally {
      for (const [k, d] of before) if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k];
    }
  });

  describe('served by the server', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-app-'));
    let base = '';
    let app: ReturnType<typeof createApp>;
    before(async () => {
      app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: true, oauth: {}, webDir: fileURLToPath(new URL('../web', import.meta.url)) });
      await new Promise<void>((r) => app.server.listen(0, r));
      base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    });
    after(async () => {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    });

    it('at /app, with its manifest, service worker and icons', async () => {
      for (const at of ['/app', '/app/']) {
        const page = await fetch(base + at);
        assert.equal(page.status, 200);
        const html = await page.text();
        assert.match(html, /<link rel="manifest" href="\/app\/manifest\.webmanifest">/);
        assert.match(page.headers.get('content-security-policy') ?? '', /script-src 'self'/);
      }
      // always under /app/: at /app the page is out of its service worker's reach and notifications never turn on
      const bare = await fetch(`${base}/app?z=1`, { redirect: 'manual' });
      assert.equal(bare.status, 302);
      assert.equal(bare.headers.get('location'), '/app/?z=1');
      const manifest = await fetch(`${base}/app/manifest.webmanifest`);
      assert.equal(manifest.headers.get('content-type'), 'application/manifest+json');
      const m = await manifest.json();
      assert.equal(m.scope, '/app/');
      assert.equal(m.display, 'standalone');
      assert.ok(m.icons.some((i: any) => i.purpose === 'maskable'));
      for (const icon of m.icons) assert.equal((await fetch(base + icon.src)).status, 200, icon.src);
      const sw = await fetch(`${base}/app/sw.js`);
      assert.equal(sw.status, 200);
      assert.match(sw.headers.get('content-type') ?? '', /javascript/);
      // the API is never kept by the service worker
      assert.match(await sw.text(), /pathname\.startsWith\('\/v1\/'\)\) return;/);
    });
  });
});
