import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';

const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-assetlinks-'));
let base = '';
let app: ReturnType<typeof createApp>;

async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, type: res.headers.get('content-type') ?? '', body: await res.json().catch(() => undefined) };
}

before(async () => {
  app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: true, oauth: {}, adminHandles: ['Szef'], webDir: path.join(import.meta.dirname, '..', 'web') });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('Android app links', () => {
  it('lists the Play signing key from the admin panel, and nothing before it is set', async () => {
    const empty = await call('GET', '/.well-known/assetlinks.json');
    assert.equal(empty.status, 200);
    assert.match(empty.type, /json/);
    assert.deepEqual(empty.body, []);

    const boss = (await call('POST', '/v1/auth/dev', undefined, { name: 'Szef' })).body.token;
    const print = Array.from({ length: 32 }, (_, i) => (i * 7 % 256).toString(16).padStart(2, '0')).join(':');
    assert.equal((await call('POST', '/v1/admin/settings', boss, { values: { 'push.androidFingerprints': [print, 'nie odcisk'] } })).status, 200);
    const links = (await call('GET', '/.well-known/assetlinks.json')).body;
    assert.equal(links.length, 1);
    assert.equal(links[0].target.package_name, 'pl.slashclient.app');
    // written in any case, given in capitals as Android expects; anything else is left out
    assert.deepEqual(links[0].target.sha256_cert_fingerprints, [print.toUpperCase()]);
  });
});
