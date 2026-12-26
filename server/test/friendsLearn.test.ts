import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it, mock } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../src/app.ts';
import { testSkin } from './png.test.ts';

/** What friends learn (invisible, avatars, repeated requests), rewards settled once, skins while Mojang is busy, slow GIFs, big communities. */

const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-audit23-'));
const FACE = 'fedcba9876543210fedcba9876543210';
const LATER = '0123456789abcdef0123456789abcdef';
let base = '';
let app: ReturnType<typeof createApp>;
let mojangBusy = false;
let laterHasSkin = false;
/** The signal the server's last request for a GIF went out with. */
let gifSignal: AbortSignal | undefined;

const fake = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  if (u.includes('media.tenor.com')) {
    gifSignal = init?.signal ?? undefined;
    return new Response(Buffer.from('GIF89a-made-up-bytes'), { headers: { 'Content-Type': 'image/gif' } });
  }
  if (mojangBusy) return new Response('', { status: 429 });
  if (u.endsWith(FACE) || (u.endsWith(LATER) && laterHasSkin)) {
    const value = Buffer.from(JSON.stringify({ textures: { SKIN: { url: 'https://textures.minecraft.net/texture/face' } } })).toString('base64');
    return new Response(JSON.stringify({ properties: [{ name: 'textures', value }] }));
  }
  if (u === 'https://textures.minecraft.net/texture/face') return new Response(new Uint8Array(testSkin()));
  return new Response('', { status: 404 });
}) as typeof fetch;

async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
type Player = { token: string; user: { id: string; handle: string } };
const login = async (name: string) => (await call('POST', '/v1/auth/dev', undefined, { name })).body as Player;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function connect(token: string, status = 'online') {
  const ws = new WebSocket(base.replace('http', 'ws') + '/v1/ws');
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'auth', token, presence: { status } }));
  for (let i = 0; i < 100 && !events.some((e) => e.type === 'ready'); i++) await wait(20);
  return { ws, events };
}
async function friends(a: Player, b: Player) {
  await call('POST', '/v1/friends/requests', a.token, { handle: b.user.handle });
  await call('POST', `/v1/friends/requests/${a.user.id}/accept`, b.token);
}

before(async () => {
  app = createApp({
    dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: true, loginsPerMinute: 1000, oauth: {}, adminHandles: ['Szefowa'], fetchImpl: fake,
  });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('what friends learn', () => {
  it('an invisible player looks gone from the moment they hid, and leaving says nothing new', async () => {
    const ania = await login('AniaNiew');
    const bartek = await login('BartekNiew');
    await friends(ania, bartek);
    const seen = await connect(bartek.token);
    const longAgo = Date.now() - 86_400_000;
    const old = () => app.db.sql.prepare('UPDATE users SET last_seen = ? WHERE uuid = ?').run(longAgo, ania.user.id);
    const ofAnia = () => seen.events.filter((e) => e.type === 'presence' && e.id === ania.user.id).map((e) => e.presence);

    // seen online, then hidden: as if they had just left
    old();
    const me = await connect(ania.token);
    me.ws.send(JSON.stringify({ type: 'presence', presence: { status: 'invisible' } }));
    await wait(150);
    assert.equal(ofAnia().at(-1).status, 'offline');
    assert.ok(Date.now() - ofAnia().at(-1).lastSeen < 5000);

    // the whole time hidden: neither coming nor leaving changes when they were last here
    me.ws.close();
    await wait(100);
    old();
    const hidden = await connect(ania.token, 'invisible');
    await wait(100);
    const before = ofAnia().length;
    hidden.ws.close();
    await wait(150);
    assert.equal(ofAnia().length, before);
    assert.equal(app.db.lastSeen(ania.user.id), longAgo);
    // nor does signing in, on the site or anew in the launcher; the panel still counts them as active
    await login('AniaNiew');
    assert.equal(app.db.lastSeen(ania.user.id), longAgo);
    assert.equal(app.db.sql.prepare('SELECT COUNT(*) AS n FROM users').get()!.n, app.db.stats(Date.now() - 60_000).activeUsers);

    // someone visible still is "last seen now" once they leave
    const open = await connect(ania.token);
    open.ws.close();
    await wait(150);
    assert.ok(Date.now() - ofAnia().at(-1).lastSeen < 5000);
    seen.ws.close();
  });

  it('a request asked again while it waits does not notify again', async () => {
    const a = await login('PytaRaz');
    const b = await login('PytanyRaz');
    const seen = await connect(b.token);
    for (let i = 0; i < 3; i++) assert.equal((await call('POST', '/v1/friends/requests', a.token, { handle: b.user.handle })).body.status, 'sent');
    await wait(100);
    assert.equal(seen.events.filter((e) => e.type === 'friends' && e.request).length, 1);
    seen.ws.close();
  });

  it('a new avatar reaches the friends, the same one again does not', async () => {
    const a = await login('NowaTwarz');
    const b = await login('WidziTwarz');
    await friends(a, b);
    // two Minecraft accounts: two faces to choose from
    const add = app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid, label) VALUES ('minecraft', ?, ?, ?)");
    add.run('a'.repeat(32), a.user.id, 'Pierwsza');
    add.run('b'.repeat(32), a.user.id, 'Druga');
    const seen = await connect(b.token);
    const count = () => seen.events.filter((e) => e.type === 'friends').length;
    const start = count();
    assert.equal((await call('POST', '/v1/me', a.token, { avatarSource: 'b'.repeat(32) })).status, 200);
    await wait(100);
    assert.equal(count(), start + 1);
    await call('POST', '/v1/me', a.token, { avatarSource: 'b'.repeat(32) });
    await wait(100);
    assert.equal(count(), start + 1);
    seen.ws.close();
  });
});

describe('rewards', () => {
  it('a reward raised from nothing pays only those who unlock it later, also after a restart', async () => {
    const boss = await login('Szefowa');
    const had = await login('MialaZaZero');
    const later = await login('DostalaPozniej');
    await call('POST', '/v1/admin/achievements', boss.token, { id: 'for_nothing', metric: 'manual', sparks: 0, category: 'community', name: 'Za nic', description: 'Bez nagrody.' });
    await call('POST', '/v1/admin/achievements/for_nothing/grant', boss.token, { players: [had.user.handle] });
    await call('POST', '/v1/admin/achievements/for_nothing', boss.token, { sparks: 500 });
    await call('POST', '/v1/admin/achievements/for_nothing/grant', boss.token, { players: [later.user.handle] });
    // one whose payout failed is still paid on start
    app.db.sql.prepare("DELETE FROM sparks_ledger WHERE uuid = ? AND ref = 'for_nothing'").run(later.user.id);
    const [a, b] = [app.wallet.balance(had.user.id), app.wallet.balance(later.user.id)];
    await app.achievements.backfill();
    assert.equal(app.wallet.balance(had.user.id), a);
    assert.equal(app.wallet.balance(later.user.id), b + 500);
  });

  it('taken back "with the sparks" twice takes only what was paid', async () => {
    const boss = await login('Szefowa');
    const p = await login('DwaRazyWzieta');
    app.wallet.change(p.user.id, 500, 'admin');
    await call('POST', '/v1/admin/achievements', boss.token, { id: 'taken_twice', metric: 'manual', sparks: 300, category: 'community', name: 'Dwa razy', description: 'Zabrane dwa razy.' });
    const grant = () => call('POST', '/v1/admin/achievements/taken_twice/grant', boss.token, { players: [p.user.handle] });
    const start = app.wallet.balance(p.user.id);
    await grant();
    assert.equal((await call('POST', '/v1/admin/achievements/taken_twice/revoke', boss.token, { player: p.user.handle, clawback: true })).body.taken, 300);
    await grant();
    assert.equal((await call('POST', '/v1/admin/achievements/taken_twice/revoke', boss.token, { player: p.user.handle, clawback: true })).body.taken, 0);
    await grant();
    // the same from the account's drawer
    assert.equal((await call('POST', `/v1/admin/users/${p.user.id}/extras/achievements/taken_twice/revoke`, boss.token, { clawback: true })).status, 200);
    assert.equal(app.wallet.balance(p.user.id), start);
  });
});

describe('Mojang busy', () => {
  it('keeps showing the skin from before, and asks again for a player who had none', async () => {
    const real = Date.now();
    const status = async (uuid: string) => (await fetch(`${base}/v1/head/${uuid}`)).status;
    try {
      assert.equal(await status(FACE), 200);
      assert.equal(await status(LATER), 404);
      mock.timers.enable({ apis: ['Date'], now: real + 3_700_000 });
      mojangBusy = true;
      assert.equal(await status(FACE), 200);
      mojangBusy = false;
      laterHasSkin = true;
      // the "none" from an hour ago is asked again too; busy a moment ago, so five minutes later at the latest
      mock.timers.setTime(real + 3_700_000 + 301_000);
      assert.equal(await status(LATER), 200);
      assert.equal(await status(FACE), 200);
    } finally {
      mock.timers.reset();
    }
  });
});

describe('GIFs on a slow connection', () => {
  it('only the wait for the answer has a time limit, not the download', async () => {
    const timeout = AbortSignal.timeout;
    let limited = false;
    AbortSignal.timeout = (ms) => { limited ||= ms === 20_000; return timeout.call(AbortSignal, ms); };
    try {
      assert.equal((await fetch(`${base}/v1/gifs/media?u=${encodeURIComponent('https://media.tenor.com/Tn1/ok.gif')}`)).status, 200);
      assert.ok(gifSignal);
      assert.equal(gifSignal.aborted, false);
      assert.equal(limited, false);
    } finally {
      AbortSignal.timeout = timeout;
    }
  });
});

describe('a big community', () => {
  it('tells its members a few at a time, everyone once, and nobody when nothing changed', async () => {
    const owner = await login('DuzaWlasc');
    const id = (await call('POST', '/v1/communities', owner.token, { name: 'Duza grupa' })).body.community.id as string;
    const all = await Promise.all(Array.from({ length: 30 }, async (_, i) => {
      const p = await login(`Duzy${i}`);
      assert.equal((await call('POST', `/v1/communities/${id}/join`, p.token)).status, 200);
      return connect(p.token);
    }));
    await wait(700);
    const heard = () => all.map((c) => c.events.filter((e) => e.type === 'communities' && e.id === id).length);
    const start = heard();
    const told = () => heard().filter((n, i) => n > start[i]).length;
    const made = await call('POST', `/v1/communities/${id}/channels`, owner.token, { name: 'nowy' });
    assert.equal(made.status, 200);
    await wait(60);
    assert.ok(told() > 0 && told() <= 20, `${told()} at once`);
    await wait(500);
    assert.deepEqual(heard(), start.map((n) => n + 1));
    // saved again as it is
    assert.equal((await call('POST', `/v1/communities/${id}/channels/${made.body.channel.id}`, owner.token, { name: 'nowy' })).status, 200);
    await wait(400);
    assert.deepEqual(heard(), start.map((n) => n + 1));
    for (const c of all) c.ws.close();
    await wait(100);
  });
});
