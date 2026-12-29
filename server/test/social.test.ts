import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createApp, offlineUuid } from '../src/app.ts';
import net from 'node:net';
import { LanTunnels } from '../../src/main/lan.ts';

const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-social-'));
let base = '';
let app: ReturnType<typeof createApp>;

/** Players who "joined" at Mojang: server id → Minecraft profile (what hasJoined answers). */
const joined = new Map<string, { id: string; name: string }>();
/** Microsoft codes the "player" has typed: device code → which user. */
const typedCodes = new Map<string, string>();
let deviceCodes = 0;
/** What Microsoft answers next to "typed yet?", before it is itself again. */
const microsoftTrouble: (() => Response)[] = [];

// a fake Discord, so sign-in can be tested without the internet
const fakeFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith('https://sessionserver.mojang.com/session/minecraft/hasJoined?')) {
    const q = new URL(url).searchParams;
    const p = joined.get(q.get('serverId') ?? '');
    return p && p.name === q.get('username') ? Response.json({ ...p, properties: [] }) : new Response(null, { status: 204 });
  }
  if (url.endsWith('/oauth2/v2.0/devicecode')) {
    const n = ++deviceCodes;
    return Response.json({ device_code: `device-${n}`, user_code: `CODE${n}`, verification_uri: 'https://www.microsoft.com/link', interval: 0, expires_in: 900 });
  }
  if (url.endsWith('discord.com/api/oauth2/token')) return Response.json({ access_token: 'discord-token' });
  if (url === 'https://oauth2.googleapis.com/token') {
    const claims = Buffer.from(JSON.stringify({ sub: 'g-1', name: 'Zosia Nowak', picture: 'https://evil.example/x.png' })).toString('base64url');
    return Response.json({ id_token: `x.${claims}.y` });
  }
  if (url === 'https://github.com/login/oauth/access_token') return Response.json({ access_token: 'gh-token' });
  if (url === 'https://api.github.com/user') return Response.json({ id: 7, login: 'octo', name: null, avatar_url: 'https://avatars.githubusercontent.com/u/7' });
  if (url.endsWith('/oauth2/v2.0/token')) {
    const trouble = microsoftTrouble.shift();
    if (trouble) return trouble();
    // until the code is typed Microsoft says "pending"; then the typed code says which user signed in
    const code = typedCodes.get(new URLSearchParams(String(init?.body)).get('device_code') ?? '');
    if (!code) return Response.json({ error: 'authorization_pending' }, { status: 400 });
    const claims = Buffer.from(JSON.stringify({ sub: `ms-${code}`, name: code === 'jan' ? 'Jan Kowalski' : 'Ola' })).toString('base64url');
    return Response.json({ id_token: `x.${claims}.y` });
  }
  if (url.endsWith('/users/@me')) return Response.json({ id: '42', username: 'kasia', global_name: 'Kasia', avatar: 'abc' });
  throw new Error(`unexpected ${url}`);
};

async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}
const login = async (name: string) => (await call('POST', '/v1/auth/dev', undefined, { name })).body as { token: string; user: { id: string } };

/** A connected launcher that collects the events it gets. */
async function connect(token: string, presence?: unknown) {
  const ws = new WebSocket(base.replace('http', 'ws') + '/v1/ws');
  const events: any[] = [];
  ws.on('message', (d) => events.push(JSON.parse(String(d))));
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ type: 'auth', token, presence }));
  const waitFor = async (pred: (e: any) => boolean) => {
    for (let i = 0; i < 100; i++) {
      const hit = events.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('event did not come');
  };
  await waitFor((e) => e.type === 'ready');
  return { ws, events, waitFor };
}

before(async () => {
  app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: true, loginsPerMinute: 1000, adminHandles: ['Tomek', 'Szefowa'], oauth: { discord: { clientId: 'id', clientSecret: 'secret' }, microsoft: { clientId: 'ms', clientSecret: '' }, google: { clientId: 'g', clientSecret: 's' }, github: { clientId: 'gh', clientSecret: 's' } }, fetchImpl: fakeFetch });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('social server', () => {
  it('needs a session', async () => {
    assert.equal((await call('GET', '/v1/friends')).status, 401);
    assert.equal((await call('GET', '/v1/friends', 'nope')).status, 401);
  });

  /** The launcher's Minecraft sign-in: `name` (Mojang id `id`) "joins" the server id at Mojang. */
  async function minecraftLogin(name: string, id: string, token?: string, join = true) {
    const { serverId } = (await call('POST', '/v1/auth/minecraft/start')).body;
    if (join) joined.set(serverId, { id, name });
    return call('POST', '/v1/auth/minecraft/finish', token, { serverId, name });
  }
  const mcId = (n: number) => String(n).repeat(32).slice(0, 32);

  it('gives accounts their Minecraft face as avatar, or the sign-in picture when picked', async () => {
    const ala = await login('AlaAvatar');
    // no Minecraft account and no picture: none (the pages show a letter)
    assert.equal((await call('GET', '/v1/me', ala.token)).body.avatar, '');
    await minecraftLogin('AlaMC', mcId(9), ala.token);
    const me = (await call('GET', '/v1/me', ala.token)).body;
    assert.equal(me.avatar, `/v1/head/${mcId(9)}`);
    assert.equal(me.avatarSource, mcId(9));
    assert.deepEqual(me.avatars, { minecraft: [{ uuid: mcId(9), name: 'AlaMC', url: `/v1/head/${mcId(9)}` }], provider: '' });
    // the provider's picture picked, but there is none: still the face
    assert.equal((await call('POST', '/v1/me', ala.token, { avatarSource: 'provider' })).body.avatar, `/v1/head/${mcId(9)}`);
    assert.equal((await call('POST', '/v1/me', ala.token, { avatarSource: 'gravatar' })).body.error, 'bad_request');
    // a second Minecraft account: its face can be the avatar instead (not someone else's)
    await minecraftLogin('AlaAlt', mcId(8), ala.token);
    // listed in the order they were linked (AlaAlt would come first by name), the avatar still the first one's
    const two = (await call('GET', '/v1/me', ala.token)).body;
    assert.deepEqual(two.avatars.minecraft.map((m: any) => m.name), ['AlaMC', 'AlaAlt']);
    assert.equal(two.avatar, `/v1/head/${mcId(9)}`);
    const picked = (await call('POST', '/v1/me', ala.token, { avatarSource: mcId(8) })).body;
    assert.equal(picked.avatar, `/v1/head/${mcId(8)}`);
    assert.equal(picked.avatarSource, mcId(8));
    assert.equal((await call('POST', '/v1/me', ala.token, { avatarSource: mcId(1) })).body.error, 'bad_request');
  });

  it('an unlinked Discord takes its picture along, and the last way to sign in stays', async () => {
    const p = await login('OdpinaDiscorda');
    app.db.link('discord', '777777777777777777', p.user.id);
    app.db.sql.prepare("UPDATE users SET avatar = 'https://cdn.discordapp.com/avatars/777777777777777777/a.png' WHERE uuid = ?").run(p.user.id);
    assert.equal((await call('DELETE', '/v1/me/providers/discord', p.token)).body.avatars.provider, '');
    // two Discords and nothing else: both would go at once
    app.db.link('discord', '777777777777777777', p.user.id);
    app.db.link('discord', '888888888888888888', p.user.id);
    app.db.sql.prepare("DELETE FROM identities WHERE uuid = ? AND provider = 'dev'").run(p.user.id);
    assert.equal((await call('DELETE', '/v1/me/providers/discord', p.token)).body.error, 'last_provider');
  });

  it('starts accounts with Minecraft, proven at Mojang, and links more Minecraft accounts', async () => {
    // not joined at Mojang: no account
    assert.equal((await minecraftLogin('Kasia', mcId(1), undefined, false)).body.error, 'not_verified');
    // a name kept for an admin (ADMIN_HANDLES) with no account yet: a Minecraft account of that name gets another
    const taken = (await minecraftLogin('Szefowa', mcId(7))).body;
    assert.notEqual(taken.user.handle.toLowerCase(), 'szefowa');
    assert.equal((await call('GET', '/v1/admin/users', taken.token)).status, 403);
    const kasia = (await minecraftLogin('Kasia', mcId(1))).body;
    assert.equal(kasia.user.handle, 'Kasia');
    assert.deepEqual(kasia.user.minecraft, [{ uuid: mcId(1), name: 'Kasia', loadout: null }]);
    // a server id works once
    const { serverId } = (await call('POST', '/v1/auth/minecraft/start')).body;
    joined.set(serverId, { id: mcId(1), name: 'Kasia' });
    assert.equal((await call('POST', '/v1/auth/minecraft/finish', undefined, { serverId, name: 'Kasia' })).status, 200);
    assert.equal((await call('POST', '/v1/auth/minecraft/finish', undefined, { serverId, name: 'Kasia' })).body.error, 'login_expired');
    // a second Minecraft account joins the same SlashClient account
    const linked = (await minecraftLogin('KasiaPvP', mcId(2), kasia.token)).body;
    assert.equal(linked.linked, true);
    assert.deepEqual(linked.user.minecraft.map((m: { name: string }) => m.name), ['Kasia', 'KasiaPvP']);
    assert.equal((await minecraftLogin('KasiaPvP', mcId(2))).body.user.id, kasia.user.id);
    // someone else's Minecraft account: the launcher is switched to that account, nothing is taken over
    const other = (await minecraftLogin('Brat', mcId(3))).body;
    const switched = (await minecraftLogin('Brat', mcId(3), kasia.token)).body;
    assert.equal(switched.switched, true);
    assert.equal(switched.user.id, other.user.id);
    assert.equal((await call('GET', '/v1/me', kasia.token)).body.minecraft.length, 2);
    // a Minecraft account can go while another way to sign in is left
    const after = (await call('DELETE', `/v1/me/minecraft/${mcId(2)}`, kasia.token)).body;
    assert.deepEqual(after.minecraft, [{ uuid: mcId(1), name: 'Kasia', loadout: null }]);
    assert.equal((await call('DELETE', `/v1/me/minecraft/${mcId(1)}`, kasia.token)).body.error, 'last_provider');
  });

  /** The provider's redirect lands on "Czy to Ty?"; the player answers with one of its two links. */
  async function callback(provider: string, state: string, answer: 'confirm' | 'cancel' = 'confirm') {
    const page = await fetch(`${base}/v1/auth/${provider}/callback?state=${state}&code=xyz`);
    const html = await page.text();
    const link = new RegExp(`href="(/v1/auth/${answer}\\?[^"]+)"`).exec(html)?.[1]?.replace(/&amp;/g, '&');
    if (!link) return { status: page.status, html };
    const done = await fetch(base + link);
    return { status: done.status, html, link };
  }

  /** Which sign-ins may start an account, set in the admin panel. */
  async function signupWith(list: string[]) {
    const boss = await login('Tomek');
    assert.equal((await call('POST', '/v1/admin/settings', boss.token, { values: { 'profiles.signupProviders': list } })).status, 200);
  }

  it('signs in with Discord only to an account it was linked to', async () => {
    await signupWith([]);
    const discordLogin = async (token?: string) => {
      const { state, url } = (await call('POST', '/v1/auth/discord/start', token)).body;
      assert.match(url, /discord\.com\/oauth2\/authorize/);
      // Discord always asks (with "none" it let a link someone else started through without a question)
      assert.doesNotMatch(url, /prompt=none/);
      assert.equal((await call('GET', `/v1/auth/poll?state=${state}`)).body.pending, true);
      const page = await callback('discord', state);
      return { page: page.status, done: await call('GET', `/v1/auth/poll?state=${state}`) };
    };
    // nobody has this Discord account yet: no new account from Discord
    const first = await discordLogin();
    assert.equal(first.page, 400);
    assert.equal(first.done.body.error, 'not_linked');
    // linked from a signed-in account, Discord then opens it
    const owner = (await minecraftLogin('Discordowy', mcId(4))).body;
    const link = await discordLogin(owner.token);
    assert.equal(link.done.body.linked, true);
    const again = await discordLogin();
    assert.equal(again.page, 200);
    assert.equal(again.done.body.user.id, owner.user.id);
    // the name stays the account's own; Discord's picture is kept, but the avatar is the Minecraft face until picked
    assert.equal(again.done.body.user.name, 'Discordowy');
    assert.match(again.done.body.user.avatar, /^\/v1\/head\//);
    const token = again.done.body.token;
    assert.match((await call('GET', '/v1/me', token)).body.avatars.provider, /cdn\.discordapp\.com/);
    assert.match((await call('POST', '/v1/me', token, { avatarSource: 'provider' })).body.avatar, /cdn\.discordapp\.com/);
    // the result is handed out once
    assert.equal(again.done.status, 200);
    await signupWith(['microsoft', 'discord', 'google', 'github']);
  });

  /** A Microsoft sign-in with a code: `who` types it on microsoft.com/link, optionally linking to a session. */
  async function microsoftLogin(who: string, token?: string, handle?: string) {
    const start = (await call('POST', '/v1/auth/microsoft/start', token, handle === undefined ? undefined : { handle })).body;
    assert.equal(start.url, 'https://www.microsoft.com/link');
    assert.match(start.code, /^CODE\d+$/);
    // nobody has typed it yet
    assert.equal((await call('GET', `/v1/auth/poll?state=${start.state}`)).body.pending, true);
    typedCodes.set(`device-${start.code.slice(4)}`, who);
    for (let i = 0; i < 50; i++) {
      const res = await call('GET', `/v1/auth/poll?state=${start.state}`);
      if (!res.body.pending) return res;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the sign-in did not finish');
  }

  it('a bad moment of Microsoft or the network does not end the sign-in, a refusal does', async () => {
    await signupWith([]);
    microsoftTrouble.push(() => new Response('busy', { status: 503 }), () => new Response('{}', { status: 429 }), () => { throw new TypeError('fetch failed'); });
    assert.equal((await microsoftLogin('chwilowy')).body.error, 'not_linked');
    assert.equal(microsoftTrouble.length, 0);
    const start = (await call('POST', '/v1/auth/microsoft/start')).body;
    microsoftTrouble.push(() => Response.json({ error: 'authorization_declined' }, { status: 400 }));
    let res = await call('GET', `/v1/auth/poll?state=${start.state}`);
    for (let i = 0; i < 50 && res.body.pending; i++) {
      await new Promise((r) => setTimeout(r, 100));
      res = await call('GET', `/v1/auth/poll?state=${start.state}`);
    }
    assert.equal(res.body.error, 'provider_failed');
  });

  it('signs in with Microsoft once linked, and keeps one Microsoft account per SlashClient account', async () => {
    await signupWith([]);
    assert.equal((await microsoftLogin('jan')).body.error, 'not_linked');
    await signupWith(['microsoft', 'discord', 'google', 'github']);
    const jan = (await minecraftLogin('Jan', mcId(5))).body;
    assert.equal((await microsoftLogin('jan', jan.token)).body.linked, true);
    assert.equal((await microsoftLogin('jan')).body.user.id, jan.user.id);

    const dev = await login('Linker');
    const linked = (await microsoftLogin('ola', dev.token)).body;
    assert.deepEqual(linked.user.providers, ['dev', 'microsoft']);
    assert.equal((await microsoftLogin('ola')).body.user.id, dev.user.id);
    // Jan's Microsoft account already belongs to Jan
    assert.equal((await microsoftLogin('jan', dev.token)).body.error, 'already_linked');
    const after = await call('DELETE', '/v1/me/providers/microsoft', dev.token);
    assert.deepEqual(after.body.providers, ['dev']);
    assert.equal((await call('DELETE', '/v1/me/providers/dev', dev.token)).status, 404);
  });

  it('creates an account with a sign-in the admin allows, and the player picks their nick', async () => {
    assert.deepEqual((await call('GET', '/v1/health')).body.signup, ['discord', 'microsoft', 'google', 'github']);
    // Microsoft without Minecraft: a new account, not named after the person ("Gracz1234")
    const made = (await microsoftLogin('nowy')).body;
    assert.match(made.user.handle, /^Gracz\d{4}$/);
    assert.equal(made.user.name, made.user.handle);
    assert.deepEqual(made.user.providers ?? (await call('GET', '/v1/me', made.token)).body.providers, ['microsoft']);
    assert.equal((await microsoftLogin('nowy')).body.user.id, made.user.id);
    const token = made.token;
    assert.equal((await call('GET', '/v1/me', token)).body.handleChangeAt, 0);
    // a nick of one's own: checked, taken ones and admins' by configuration refused
    assert.equal((await call('POST', '/v1/me/handle', token, { handle: 'zły nick!' })).body.error, 'bad_handle');
    await login('Zajety');
    assert.equal((await call('POST', '/v1/me/handle', token, { handle: 'zajety' })).body.error, 'handle_taken');
    assert.equal((await call('POST', '/v1/me/handle', token, { handle: 'tomek' })).body.error, 'handle_reserved');
    const changed = await call('POST', '/v1/me/handle', token, { handle: '@NowyGracz' });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.handle, 'NowyGracz');
    assert.equal(changed.body.name, 'NowyGracz');
    assert.ok(changed.body.handleChangeAt > Date.now() + 29 * 86_400_000);
    // the next change waits, only the letters' case does not
    const soon = await call('POST', '/v1/me/handle', token, { handle: 'Inny' });
    assert.equal(soon.status, 429);
    assert.equal(soon.body.error, 'handle_cooldown');
    assert.equal((await call('POST', '/v1/me/handle', token, { handle: 'nowygracz' })).body.handle, 'nowygracz');
    // the admin switches it off: no changes, no new accounts
    const boss = await login('Tomek');
    await call('POST', '/v1/admin/settings', boss.token, { values: { 'profiles.handleChanges': false, 'feature.registration': false } });
    assert.equal((await call('GET', '/v1/me', token)).body.handleChangeAt, null);
    assert.equal((await call('POST', '/v1/me/handle', token, { handle: 'Jeszcze' })).body.error, 'feature_disabled');
    assert.equal((await microsoftLogin('kolejny')).body.error, 'feature_disabled');
    assert.deepEqual((await call('GET', '/v1/health')).body.signup, []);
    await call('POST', '/v1/admin/settings', boss.token, { values: { 'profiles.handleChanges': true, 'feature.registration': true } });
  });

  it('asks a new account for its nick after the sign-in, when the website says it will', async () => {
    const start = (await call('POST', '/v1/auth/microsoft/start', undefined, { askHandle: true })).body;
    typedCodes.set(`device-${start.code.slice(4)}`, 'wybrany');
    await login('Ola');
    let polled: any;
    for (let i = 0; i < 50 && !(polled = (await call('GET', `/v1/auth/poll?state=${start.state}`)).body).signup; i++) await new Promise((r) => setTimeout(r, 100));
    // no account yet, no session: a ticket, and the name on the account as a nick to start from
    assert.equal(polled.token, undefined);
    assert.equal(polled.signup.suggestion, 'Ola2');
    const ticket = polled.signup.ticket;
    for (const [handle, error] of [['a b', 'bad_handle'], ['nowygracz', 'handle_taken'], ['TOMEK', 'handle_reserved']]) {
      assert.equal((await call('POST', '/v1/auth/signup', undefined, { ticket, handle })).body.error, error);
    }
    const made = (await call('POST', '/v1/auth/signup', undefined, { ticket, handle: 'Wybrany_Nick' })).body;
    assert.equal(made.user.handle, 'Wybrany_Nick');
    assert.equal(made.user.name, 'Wybrany_Nick');
    assert.equal((await call('GET', '/v1/me', made.token)).body.handle, 'Wybrany_Nick');
    // the ticket is used up; the same Microsoft account then just signs in
    assert.equal((await call('POST', '/v1/auth/signup', undefined, { ticket, handle: 'Drugi' })).body.error, 'login_expired');
    assert.equal((await microsoftLogin('wybrany')).body.user.handle, 'Wybrany_Nick');
    // an account that exists is not asked
    const again = (await call('POST', '/v1/auth/discord/start', undefined, { askHandle: true })).body;
    await callback('discord', again.state);
    assert.equal((await call('GET', `/v1/auth/poll?state=${again.state}`)).body.user.handle, 'Discordowy');
  });

  it('moves a login from another account of the player, when asked', async () => {
    /** Linking Microsoft (`who` types the code) to `token`'s account, as launchers from 0.9.75 ask. */
    const link = async (who: string, token: string) => {
      const start = (await call('POST', '/v1/auth/microsoft/start', token, { askMove: true })).body;
      typedCodes.set(`device-${start.code.slice(4)}`, who);
      for (let i = 0; i < 50; i++) {
        const res = (await call('GET', `/v1/auth/poll?state=${start.state}`)).body;
        if (!res.pending) return res;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('the sign-in did not finish');
    };
    const mover = await login('Przenosi');
    // Jan's Microsoft: Jan keeps his account (he has Minecraft too)
    const offer = (await link('jan', mover.token)).move;
    assert.equal(offer.handle, 'Jan');
    assert.equal(offer.removes, false);
    assert.equal(offer.blocked, '');
    // someone else cannot use the ticket
    const stranger = await login('Obcy');
    assert.equal((await call('POST', '/v1/me/move-login', stranger.token, { ticket: offer.ticket })).body.error, 'login_expired');
    const moved = (await call('POST', '/v1/me/move-login', mover.token, { ticket: offer.ticket })).body;
    assert.deepEqual(moved.moved, { from: 'Jan', removed: false });
    assert.ok(moved.providers.includes('microsoft'));
    assert.equal((await microsoftLogin('jan')).body.user.handle, 'Przenosi');
    // Wybrany_Nick had only Microsoft: the account goes to the deleted ones
    const mover2 = await login('Przenosi2');
    const offer2 = (await link('wybrany', mover2.token)).move;
    assert.equal(offer2.handle, 'Wybrany_Nick');
    assert.equal(offer2.removes, true);
    // a monthly support still being charged keeps the account: removing it would not stop the payments
    const sub = { id: 'sub_move', provider: 'stripe', user: app.db.userByHandle('Wybrany_Nick')!.id, tier: 'supporter', status: 'active', amount: 1000, currency: 'PLN' as const,
      periodEnd: 0, cancelAtPeriodEnd: false, customer: '', payment: '', mode: 'live' as const, createdAt: 1, updatedAt: 1 };
    app.support.store.saveSubscription(sub);
    assert.equal((await call('POST', '/v1/me/move-login', mover2.token, { ticket: offer2.ticket })).body.error, 'move_has_support');
    const boss = await login('Tomek');
    assert.equal((await call('DELETE', `/v1/admin/users/${sub.user}`, boss.token)).body.error, 'has_subscription');
    app.support.store.saveSubscription({ ...sub, status: 'canceled', updatedAt: 2 });
    const moved2 = (await call('POST', '/v1/me/move-login', mover2.token, { ticket: offer2.ticket })).body;
    assert.deepEqual(moved2.moved, { from: 'Wybrany_Nick', removed: true });
    assert.equal((await microsoftLogin('wybrany')).body.user.handle, 'Przenosi2');
    // the copy the admin can bring back still has its login (free again once Przenosi2 unlinks it)
    const copy = JSON.parse((app.db.sql.prepare('SELECT data FROM deleted_accounts WHERE uuid = ?').get(sub.user) as { data: string }).data);
    assert.deepEqual(copy.identities.map((i: any) => i.provider), ['microsoft']);
    assert.equal((await call('GET', '/v1/profiles/Wybrany_Nick', mover2.token)).status, 404);
    // older launchers (no askMove) are told it is someone else's, as before
    assert.equal((await microsoftLogin('wybrany', mover.token)).body.error, 'already_linked');
  });

  it('signs in with Google and GitHub once linked', async () => {
    const zosia = (await minecraftLogin('Zosia', mcId(6))).body;
    for (const [provider, avatar] of [['google', ''], ['github', 'https://avatars.githubusercontent.com/u/7']]) {
      for (const token of [zosia.token, undefined]) {
        const { state, url } = (await call('POST', `/v1/auth/${provider}/start`, token)).body;
        assert.match(url, provider === 'google' ? /accounts\.google\.com/ : /github\.com\/login\/oauth/);
        await callback(provider, state);
        const done = (await call('GET', `/v1/auth/poll?state=${state}`)).body;
        if (token) assert.equal(done.linked, true);
        else {
          assert.equal(done.user.id, zosia.user.id);
          // pictures only from the provider's own host (Google's fake one is left out); the avatar stays the Minecraft face
          const me = (await call('GET', '/v1/me', done.token)).body;
          assert.equal(me.avatars.provider, avatar || me.avatars.provider);
          if (avatar) assert.equal(me.avatar, me.avatars.minecraft[0]?.url || avatar);
        }
      }
    }
    assert.deepEqual((await call('GET', '/v1/health')).body.providers, ['discord', 'microsoft', 'google', 'github']);
  });

  it('does not hand an account to whoever started the sign-in until its player confirms it', async () => {
    // the Discord account the fake provider signs in with belongs to "Discordowy" (linked above)
    // someone else starts a sign-in and sends the provider's link round; the player opens it
    const attack = (await call('POST', '/v1/auth/discord/start')).body;
    assert.match(attack.confirm, /^\d{4}$/);
    const page = await fetch(`${base}/v1/auth/discord/callback?state=${attack.state}&code=xyz`);
    const html = await page.text();
    assert.equal(page.status, 200);
    // the question, with the code to compare, and no other site may frame it
    assert.match(html, /Czy to Ty\?/);
    assert.ok(html.includes(attack.confirm));
    assert.match(String(page.headers.get('content-security-policy')), /frame-ancestors 'none'/);
    assert.equal((await call('GET', `/v1/auth/poll?state=${attack.state}`)).body.pending, true);
    // a made-up key does nothing, the same provider code cannot be used twice
    assert.equal((await fetch(`${base}/v1/auth/confirm?state=${attack.state}&key=zly`)).status, 400);
    assert.equal((await fetch(`${base}/v1/auth/discord/callback?state=${attack.state}&code=xyz`)).status, 400);
    assert.equal((await call('GET', `/v1/auth/poll?state=${attack.state}`)).body.pending, true);
    // "Nie, anuluj": nobody is signed in
    const key = /key=([\w-]+)/.exec(html)![1];
    assert.equal((await fetch(`${base}/v1/auth/cancel?state=${attack.state}&key=${key}`)).status, 200);
    assert.equal((await call('GET', `/v1/auth/poll?state=${attack.state}`)).body.error, 'provider_denied');
    assert.equal((await fetch(`${base}/v1/auth/confirm?state=${attack.state}&key=${key}`)).status, 400);

    // someone links to their own account and sends the link round: the page names whose account it goes to
    const linker = await login('Podpinacz');
    const linking = (await call('POST', '/v1/auth/discord/start', linker.token)).body;
    const linkPage = await (await fetch(`${base}/v1/auth/discord/callback?state=${linking.state}&code=xyz`)).text();
    assert.ok(linkPage.includes(`do konta SlashClient @${(linker.user as { handle?: string }).handle}.`), linkPage);
    const linkKey = /key=([\w-]+)/.exec(linkPage)![1];
    assert.equal((await fetch(`${base}/v1/auth/cancel?state=${linking.state}&key=${linkKey}`)).status, 200);

    // the player's own sign-in, confirmed: the session is theirs
    const own = (await call('POST', '/v1/auth/discord/start')).body;
    assert.equal((await callback('discord', own.state)).status, 200);
    assert.equal((await call('GET', `/v1/auth/poll?state=${own.state}`)).body.user.name, 'Discordowy');
  });

  it('lets a newer launcher end its own sign-in on this computer, with the secret it kept (PKCE)', async () => {
    const { createHash } = await import('node:crypto');
    const verifier = 'v'.repeat(20) + Math.random().toString(36).slice(2) + 'x'.repeat(20);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const start = (await call('POST', '/v1/auth/discord/start', undefined, { port: 54321, challenge })).body;
    // the browser goes back to the launcher on this computer, not to "Czy to Ty?"
    const page = await fetch(`${base}/v1/auth/discord/callback?state=${start.state}&code=xyz`, { redirect: 'manual' });
    assert.equal(page.status, 302);
    const back = new URL(page.headers.get('location')!);
    assert.equal(back.origin, 'http://127.0.0.1:54321');
    assert.equal(back.searchParams.get('state'), start.state);
    const key = back.searchParams.get('key')!;
    // whoever only knows the state gets nothing, nor do the confirm links
    assert.equal((await call('GET', `/v1/auth/poll?state=${start.state}`)).body.pending, true);
    assert.equal((await fetch(`${base}/v1/auth/confirm?state=${start.state}&key=${key}`)).status, 400);
    assert.equal((await call('POST', '/v1/auth/finish', undefined, { state: start.state, key, verifier: verifier + 'x' })).status, 403);
    assert.equal((await call('POST', '/v1/auth/finish', undefined, { state: start.state, key: 'zly', verifier })).status, 403);
    const done = await call('POST', '/v1/auth/finish', undefined, { state: start.state, key, verifier });
    assert.equal(done.body.user.name, 'Discordowy');
    assert.ok(done.body.token);
    // handed out once
    assert.equal((await call('POST', '/v1/auth/finish', undefined, { state: start.state, key, verifier })).status, 404);
    assert.equal((await call('GET', `/v1/auth/poll?state=${start.state}`)).status, 404);
    // the page the launcher sends the browser to
    assert.match(await (await fetch(`${base}/v1/auth/done?ok=1&lang=en`)).text(), /Signed in/);
  });

  it('gives a free handle when the name is taken', async () => {
    const other = await call('POST', '/v1/auth/dev', undefined, { name: 'Kasia' });
    assert.equal(other.body.user.handle, 'Kasia2');
  });

  it('keeps launchers\' public keys for friends, and passes encrypted messages on untouched', async () => {
    const a = await login('Szyfr');
    const b = await login('Tajny');
    const c = await login('Obcy');
    await call('POST', '/v1/friends/requests', a.token, { handle: 'Tajny' });
    await call('POST', `/v1/friends/requests/${a.user.id}/accept`, b.token);
    const key = { device: 'ab'.repeat(12), pub: 'MCowBQYDK2VuAyEA' + 'A'.repeat(44) };
    assert.equal((await call('POST', '/v1/keys', b.token, { device: 'x', pub: key.pub })).status, 400);
    assert.equal((await call('POST', '/v1/keys', b.token, key)).body.ok, true);
    // a friend can fetch them, a stranger cannot
    assert.deepEqual((await call('GET', `/v1/keys/${b.user.id}`, a.token)).body.keys, [key]);
    assert.equal((await call('GET', `/v1/keys/${b.user.id}`, c.token)).status, 403);
    const sealed = 'e2e1:' + Buffer.from('x'.repeat(5000)).toString('base64');
    const sent = (await call('POST', `/v1/messages/${b.user.id}`, a.token, { text: sealed })).body.message;
    assert.equal(sent.text, sealed);
    assert.equal((await call('GET', `/v1/messages/${a.user.id}`, b.token)).body.messages.at(-1).text, sealed);
    // a plain message stays short; an "encrypted" one must look like one
    assert.equal((await call('POST', `/v1/messages/${b.user.id}`, a.token, { text: 'x'.repeat(2001) })).body.error, 'too_long');
    assert.equal((await call('POST', `/v1/messages/${b.user.id}`, a.token, { text: 'e2e1:<script>' })).body.error, 'bad_request');
  });

  it('makes friends, shows statuses and delivers messages live', async () => {
    const ala = await login('Ala');
    const bob = await login('Bob');
    assert.equal((await call('POST', '/v1/friends/requests', ala.token, { handle: 'nikt' })).status, 404);
    assert.equal((await call('POST', '/v1/friends/requests', ala.token, { handle: 'Ala' })).body.error, 'self');
    // messages need a friendship
    assert.equal((await call('POST', `/v1/messages/${bob.user.id}`, ala.token, { text: 'hej' })).status, 403);

    const bobLive = await connect(bob.token, { status: 'online', activity: { kind: 'launcher' } });
    const sent = await call('POST', '/v1/friends/requests', ala.token, { handle: '@bob' });
    assert.equal(sent.body.status, 'sent');
    await bobLive.waitFor((e) => e.type === 'friends' && e.request?.handle === 'Ala');
    assert.equal((await call('GET', '/v1/friends', bob.token)).body.incoming[0].handle, 'Ala');
    await call('POST', `/v1/friends/requests/${ala.user.id}/accept`, bob.token);

    const alaLive = await connect(ala.token, { status: 'online', activity: { kind: 'server', server: 'mc.example.com', version: '1.21.4' } });
    const seen = await bobLive.waitFor((e) => e.type === 'presence' && e.id === ala.user.id && e.presence.status === 'online');
    assert.equal(seen.presence.activity.server, 'mc.example.com');

    // hiding the server address
    await call('POST', '/v1/me', ala.token, { showServer: false });
    const hidden = await bobLive.waitFor((e) => e.type === 'presence' && e.id === ala.user.id && e.presence.activity && !e.presence.activity.server);
    assert.equal(hidden.presence.activity.version, '1.21.4');

    const msg = await call('POST', `/v1/messages/${bob.user.id}`, ala.token, { text: '  cześć!  ' });
    assert.equal(msg.body.message.text, 'cześć!');
    await bobLive.waitFor((e) => e.type === 'message' && e.message.text === 'cześć!');
    assert.equal((await call('GET', '/v1/friends', bob.token)).body.friends[0].unread, 1);
    await call('POST', `/v1/messages/${ala.user.id}/read`, bob.token);
    await alaLive.waitFor((e) => e.type === 'read' && e.by === bob.user.id);
    // Bob's other launchers, games and phone hear it too: that conversation is read
    await bobLive.waitFor((e) => e.type === 'read' && e.by === bob.user.id && e.with === ala.user.id);
    assert.equal((await call('GET', '/v1/friends', bob.token)).body.friends[0].unread, 0);
    const history = (await call('GET', `/v1/messages/${ala.user.id}`, bob.token)).body.messages;
    assert.equal(history.length, 1);
    assert.ok(history[0].readAt);

    alaLive.ws.send(JSON.stringify({ type: 'typing', to: bob.user.id }));
    await bobLive.waitFor((e) => e.type === 'typing' && e.from === ala.user.id);

    // invisible looks offline
    alaLive.ws.send(JSON.stringify({ type: 'presence', presence: { status: 'invisible' } }));
    await bobLive.waitFor((e) => e.type === 'presence' && e.id === ala.user.id && e.presence.status === 'offline');

    alaLive.ws.close();
    bobLive.ws.close();
  });

  it('sends game invites that stay in the chat', async () => {
    const ola = await login('Ola');
    const pit = await login('Piotr');
    assert.equal((await call('POST', `/v1/invites/${pit.user.id}`, ola.token, { server: 'skyup.pl' })).status, 403);
    await call('POST', '/v1/friends/requests', ola.token, { handle: 'Piotr' });
    await call('POST', `/v1/friends/requests/${ola.user.id}/accept`, pit.token);
    const live = await connect(pit.token);
    assert.equal((await call('POST', `/v1/invites/${pit.user.id}`, ola.token, { server: 'not a server!' })).body.error, 'bad_server');
    const sent = await call('POST', `/v1/invites/${pit.user.id}`, ola.token, { server: 'SkyUp.pl:25565', version: '26.1.2', extra: 'x' });
    // it lasts 30 minutes by default (chat.inviteMinutes), then Join is gone
    const { expiresAt, ...invite } = sent.body.message.invite;
    assert.deepEqual(invite, { server: 'skyup.pl:25565', version: '26.1.2' });
    assert.ok(Math.abs(expiresAt - (sent.body.message.at + 30 * 60_000)) < 2000, `expiresAt ${expiresAt}`);
    await live.waitFor((e) => e.type === 'message' && e.message.invite?.server === 'skyup.pl:25565');
    const history = (await call('GET', `/v1/messages/${ola.user.id}`, pit.token)).body.messages;
    assert.deepEqual(history.at(-1).invite, sent.body.message.invite);
    // plain messages have no invite field
    await call('POST', `/v1/messages/${pit.user.id}`, ola.token, { text: 'wchodzisz?' });
    assert.equal((await call('GET', `/v1/messages/${ola.user.id}`, pit.token)).body.messages.at(-1).invite, undefined);
    live.ws.close();
  });

  it('shows capes and emotes of launcher players', async () => {
    const ewa = await login('Ewa');
    const tom = await login('Tomek');
    const ewaMc = '11111111-2222-3333-4444-555555555555';
    const tomMc = '66666666-7777-8888-9999-000000000000';
    assert.equal((await call('POST', '/v1/me', ewa.token, { cape: 'nope' })).body.error, 'bad_cape');
    assert.equal((await call('POST', '/v1/me', ewa.token, { cape: 'galaxy' })).body.cape, 'galaxy');
    // nothing until the launcher links the game's player to the account
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body, { active: [], capes: {}, ranks: {}, cosmetics: {} });
    // only a Minecraft account proven at Mojang to be the player's own
    assert.equal((await call('POST', '/v1/mc/link', ewa.token, { uuid: ewaMc })).body.error, 'not_linked');
    await minecraftLogin('Ewa', ewaMc.replace(/-/g, ''), ewa.token);
    await minecraftLogin('Tomek', tomMc.replace(/-/g, ''), tom.token);
    await call('POST', '/v1/mc/link', ewa.token, { uuid: ewaMc });
    await call('POST', '/v1/mc/link', tom.token, { uuid: tomMc });
    const seen = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc, tomMc] })).body;
    assert.deepEqual(seen.capes, { [ewaMc]: 'galaxy' });
    // the logo's colour: Tomek is an admin
    assert.deepEqual(seen.ranks, { [tomMc]: 'admin' });
    // the pink friend: only HUDs that say they know it see it pink, older ones get the green friend
    await call('POST', `/v1/admin/users/${ewa.user.id}`, tom.token, { rank: 'friend_pink' });
    assert.equal((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.ranks[ewaMc], 'friend');
    assert.equal((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc], knownRanks: ['friend_pink'] })).body.ranks[ewaMc], 'friend_pink');
    await call('POST', `/v1/admin/users/${ewa.user.id}`, tom.token, { rank: '' });
    // the other slots: wings, a trail and a pet go with the cape; rank items only for that rank
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { wings: 'angel', trail: 'hearts', pet: 'allay' } })).body.loadout.wings, 'angel');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { wings: 'phoenix' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { wings: 'hearts' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { cape: 'staff_admin' })).body.error, 'bad_cape');
    // Tomek is an admin: he may wear every rank's items
    assert.equal((await call('POST', '/v1/me', tom.token, { cape: 'staff_admin', loadout: { aura: 'royal' } })).body.cape, 'staff_admin');
    const worn = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc, tomMc] })).body.cosmetics;
    assert.deepEqual(worn[ewaMc], { cape: 'galaxy', wings: 'angel', trail: 'hearts', pet: 'allay' });
    assert.deepEqual(worn[tomMc], { cape: 'staff_admin', aura: 'royal' });
    // the owner's cape: Tomek is the owner (ADMIN_HANDLES); an admin by role may not wear it
    assert.equal((await call('POST', '/v1/me', tom.token, { cape: 'staff_owner' })).body.cape, 'staff_owner');
    // a HUD that knows it shows it; older ones get the admin's cape in its place
    assert.equal((await call('POST', '/v1/mc/lookup', undefined, { uuids: [tomMc], knownRanks: ['owner_cape'] })).body.cosmetics[tomMc].cape, 'staff_owner');
    const older = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [tomMc] })).body;
    assert.equal(older.cosmetics[tomMc].cape, 'staff_admin');
    assert.equal(older.capes[tomMc], 'staff_admin');
    await call('POST', `/v1/admin/users/${ewa.user.id}`, tom.token, { role: 'admin' });
    assert.equal((await call('POST', '/v1/me', ewa.token, { cape: 'staff_owner' })).body.error, 'bad_cape');
    await call('POST', `/v1/admin/users/${ewa.user.id}`, tom.token, { role: '' });
    await call('POST', '/v1/me', tom.token, { cape: 'staff_admin' });
    // '' takes an item off
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { pet: '' } })).body.loadout.pet, undefined);
    // clothing: a hat and a top go with the rest, each only in its own slot
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { hat: 'tophat', top: 'scarf' } })).body.loadout.hat, 'tophat');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { top: 'crown' } })).body.error, 'bad_item');
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc], { cape: 'galaxy', wings: 'angel', trail: 'hearts', hat: 'tophat', top: 'scarf' });
    await call('POST', '/v1/me', ewa.token, { loadout: { hat: '', top: '' } });
    // only launchers that can draw it see it in their menu
    const askAs = async (client?: string) => (await (await fetch(`${base}/v1/cosmetics`, { headers: { Authorization: `Bearer ${ewa.token}`, ...(client ? { 'X-SlashClient': client } : {}) } })).json()) as { items: { id: string; slot: string }[] };
    assert.ok((await askAs('launcher/0.9.11')).items.some((i) => i.id === 'tophat' && i.slot === 'hat'));
    assert.ok(!(await askAs('launcher/0.9.10')).items.some((i) => i.slot === 'hat' || i.slot === 'top'));
    // kill effects: one at a time, free for everyone, only in their own slot, and only for launchers from 0.9.14 on
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { kill: 'lightning' } })).body.loadout.kill, 'lightning');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { kill: 'confetti' } })).body.loadout.kill, 'confetti');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { kill: 'hearts' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { trail: 'ghost' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc].kill, 'confetti');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { kill: '' } })).body.loadout.kill, undefined);
    const kills = (await askAs('launcher/0.9.14')).items.filter((i) => i.slot === 'kill');
    assert.equal(kills.length, 12);
    assert.ok(kills.every((i) => (i as { available?: boolean }).available));
    assert.ok(!(await askAs('launcher/0.9.13')).items.some((i) => i.slot === 'kill'));
    assert.ok(!(await askAs('mod/0.9.13')).items.some((i) => i.slot === 'kill'));
    // suits: one at a time, free for everyone, only in their own slot, worn beside the clothing, and only for launchers and mods from 0.9.20 on
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { suit: 'astronaut', hat: 'crown' } })).body.loadout.suit, 'astronaut');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { suit: 'pirate' } })).body.loadout.suit, 'pirate');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { suit: 'tophat' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { top: 'knight' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { suit: 'ghost' } })).body.error, 'bad_item');
    const ewaSuit = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc];
    assert.equal(ewaSuit.suit, 'pirate');
    assert.equal(ewaSuit.hat, 'crown');
    await call('POST', '/v1/me', ewa.token, { loadout: { suit: '', hat: '' } });
    assert.equal((await call('GET', '/v1/me', ewa.token)).body.loadout.suit, undefined);
    const suits = (await askAs('launcher/0.9.20')).items.filter((i) => i.slot === 'suit');
    assert.deepEqual(suits.map((i) => i.id), ['astronaut', 'samurai', 'pandasuit', 'dinosuit', 'knight', 'ghostsheet', 'mech', 'pirate']);
    assert.ok(suits.every((i) => (i as { available?: boolean }).available));
    assert.ok((await askAs('mod/0.9.20')).items.some((i) => i.slot === 'suit'));
    assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === 'suit'));
    assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === 'suit'));
    // held item skins: a shield and a weapon together, each only in its own slot, for launchers and mods from 0.9.20 on
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { shield: 'shield_dragon', weapon: 'sword_katana' } })).body.loadout.shield, 'shield_dragon');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { weapon: 'bow_crystal' } })).body.loadout.weapon, 'bow_crystal');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { shield: 'sword_beam' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { weapon: 'shield_ice' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { hat: 'shield_heart' } })).body.error, 'bad_item');
    const held = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc];
    assert.equal(held.shield, 'shield_dragon');
    assert.equal(held.weapon, 'bow_crystal');
    await call('POST', '/v1/me', ewa.token, { loadout: { shield: '', weapon: '' } });
    assert.equal((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc]?.shield, undefined);
    const newer = (await askAs('launcher/0.9.20')).items;
    assert.equal(newer.filter((i) => i.slot === 'shield').length, 7);
    assert.equal(newer.filter((i) => i.slot === 'weapon').length, 6);
    assert.ok(newer.filter((i) => i.slot === 'weapon').every((i) => /^(sword|bow)_/.test(i.id)));
    assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === 'shield' || i.slot === 'weapon'));
    assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === 'shield' || i.slot === 'weapon'));
    // ids are unique across all slots
    const { ITEMS } = await import('../src/cosmetics.ts');
    assert.equal(new Set(ITEMS.map((i) => i.id)).size, ITEMS.length);
    // shoes and things on the hands: each only in its own slot, worn with the rest, only for launchers and mods from 0.9.20 on
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { shoes: 'rocketboots', hands: 'boxinggloves' } })).body.loadout.shoes, 'rocketboots');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { shoes: 'wristwatch' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { hands: 'flippers' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { hat: 'mittens' } })).body.error, 'bad_item');
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc], { cape: 'galaxy', wings: 'angel', trail: 'hearts', shoes: 'rocketboots', hands: 'boxinggloves' });
    await call('POST', '/v1/me', ewa.token, { loadout: { shoes: '', hands: '' } });
    assert.equal((await call('GET', '/v1/me', ewa.token)).body.loadout.shoes, undefined);
    const limbs = (await askAs('launcher/0.9.20')).items.filter((i) => i.slot === 'shoes' || i.slot === 'hands');
    assert.deepEqual(limbs.filter((i) => i.slot === 'shoes').map((i) => i.id),
      ['sneakers_red', 'sneakers_blue', 'hikingboots', 'slippers', 'bunnyslippers', 'rocketboots', 'rollerskates', 'flippers']);
    assert.deepEqual(limbs.filter((i) => i.slot === 'hands').map((i) => i.id),
      ['boxinggloves', 'wristwatch', 'bracelet', 'spikedgauntlets', 'mittens', 'goldring', 'smartband']);
    assert.ok(limbs.every((i) => (i as { available?: boolean }).available));
    assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === 'shoes' || i.slot === 'hands'));
    assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === 'shoes' || i.slot === 'hands'));
    // ids are unique across all slots (a loadout is looked up by id alone)
    const every = (await askAs('launcher/0.9.20')).items.map((i) => i.id);
    assert.equal(new Set(every).size, every.length);
    // on the back and tails: one of each, each only in its own slot, and only for launchers and mods from 0.9.20 on
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { back: 'backpack', tail: 'foxtail' } })).body.loadout.back, 'backpack');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { back: 'kitsune' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { tail: 'katana' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { hat: 'cattail' } })).body.error, 'bad_item');
    const gear = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc];
    assert.equal(gear.back, 'backpack');
    assert.equal(gear.tail, 'foxtail');
    // a back item and a cape may both be picked: the game draws the back item in the cape's place
    assert.equal(gear.cape, 'galaxy');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { back: '', tail: '' } })).body.loadout.back, undefined);
    const backs = (await askAs('launcher/0.9.20')).items.filter((i) => i.slot === 'back');
    const tails = (await askAs('mod/0.9.20')).items.filter((i) => i.slot === 'tail');
    assert.equal(backs.length, 8);
    assert.equal(tails.length, 7);
    assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === 'back' || i.slot === 'tail'));
    assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === 'back' || i.slot === 'tail'));
    // rings and movement effects: free, each only in its own slot, and only for launchers and mods from 0.9.20 on
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { ring: 'ring_runes', move: 'move_steps' } })).body.loadout.ring, 'ring_runes');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { ring: 'move_jump' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { move: 'ring_galaxy' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { move: 'move_landing' } })).body.loadout.move, 'move_landing');
    const ringMove = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc] })).body.cosmetics[ewaMc];
    assert.equal(ringMove.ring, 'ring_runes');
    assert.equal(ringMove.move, 'move_landing');
    assert.equal((await call('POST', '/v1/me', ewa.token, { loadout: { ring: '', move: '' } })).body.loadout.ring, undefined);
    for (const slot of ['ring', 'move']) {
      const got = (await askAs('launcher/0.9.20')).items.filter((i) => i.slot === slot);
      assert.equal(got.length, slot === 'ring' ? 8 : 7, slot);
      assert.ok(got.every((i) => (i as { available?: boolean }).available), slot);
      assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === slot), slot);
      assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === slot), slot);
      assert.ok((await askAs('mod/0.9.20')).items.some((i) => i.slot === slot), slot);
    }
    const catalog = (await call('GET', '/v1/cosmetics', ewa.token)).body;
    assert.ok(catalog.items.some((i: any) => i.id === 'phoenix' && i.rank === 'partner' && !i.available));
    assert.ok(catalog.items.some((i: any) => i.id === 'angel' && i.slot === 'wings' && i.available));

    // on an offline-mode server Ewa's uuid is made from her name: the cape goes with it too
    assert.equal(offlineUuid('Guardes'), 'e2f755a8-fc71-367d-8353-0c1f31b4ee12');
    const ewaOffline = offlineUuid('Ewa');
    await call('POST', '/v1/mc/heartbeat', undefined, { uuid: ewaOffline });
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaOffline] })).body.capes, { [ewaOffline]: 'galaxy' });
    assert.deepEqual(seen.active.sort(), [ewaMc, tomMc].sort());

    // each Minecraft account may have its own set; it starts from the account's and replaces it
    const ewaAlt = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    await minecraftLogin('EwaPvP', ewaAlt.replace(/-/g, ''), ewa.token);
    assert.equal((await call('POST', '/v1/me', ewa.token, { character: tomMc, cape: 'ocean' })).body.error, 'not_linked');
    const mine = (await call('POST', '/v1/me', ewa.token, { character: ewaAlt, cape: 'ember', loadout: { wings: '', aura: 'portal' } })).body;
    assert.deepEqual(mine.minecraft.find((m: any) => m.name === 'EwaPvP').loadout, { trail: 'hearts', cape: 'ember', aura: 'portal' });
    assert.equal(mine.minecraft.find((m: any) => m.name === 'Ewa').loadout, null);
    assert.equal((await call('POST', '/v1/me', ewa.token, { character: ewaAlt, loadout: { wings: 'phoenix' } })).body.error, 'bad_item');
    await call('POST', '/v1/mc/link', ewa.token, { uuid: ewaAlt });
    const both = (await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaMc, ewaAlt] })).body.cosmetics;
    assert.deepEqual(both[ewaAlt], { trail: 'hearts', cape: 'ember', aura: 'portal' });
    assert.deepEqual(both[ewaMc], { cape: 'galaxy', wings: 'angel', trail: 'hearts' });
    // the admin panel shows what each Minecraft account wears, not only the account's own cape
    const listed = (await call('GET', `/v1/admin/users/${ewa.user.id}`, tom.token)).body;
    assert.deepEqual(listed.worn, [{ name: 'Ewa', cape: 'galaxy' }, { name: 'EwaPvP', cape: 'ember' }]);
    const capes = (await call('GET', '/v1/admin/stats', tom.token)).body.capes;
    assert.ok(capes.galaxy >= 1 && capes.ember >= 1);
    // back to the account's set
    await call('POST', '/v1/me', ewa.token, { character: ewaAlt, own: false });
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [ewaAlt] })).body.cosmetics[ewaAlt], { cape: 'galaxy', wings: 'angel', trail: 'hearts' });

    // emotes reach launcher players on the same server, not others
    const onServer = { status: 'online', activity: { kind: 'server', server: 'skyup.pl' } };
    const ewaLive = await connect(ewa.token, onServer);
    const tomLive = await connect(tom.token, onServer);
    const ola = await login('Olka');
    const olaLive = await connect(ola.token, { status: 'online', activity: { kind: 'server', server: 'other.pl' } });
    assert.equal((await call('POST', '/v1/mc/emote', ewa.token, { uuid: tomMc, emote: 'wave' })).body.error, 'not_linked');
    assert.equal((await call('POST', '/v1/mc/emote', ewa.token, { uuid: ewaMc, emote: 'dance' })).status, 400);
    await call('POST', '/v1/mc/emote', ewa.token, { uuid: ewaMc, emote: 'wave' });
    await tomLive.waitFor((e) => e.type === 'emote' && e.uuid === ewaMc && e.emote === 'wave');
    await ewaLive.waitFor((e) => e.type === 'emote' && e.uuid === ewaMc);
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(!olaLive.events.some((e) => e.type === 'emote'));
    for (const l of [ewaLive, tomLive, olaLive]) l.ws.close();
  });

  it('lets players push a wheelbarrow (the prop slot), seen only by launchers from 0.9.20 on', async () => {
    const ola = await login('OlaTaczka');
    const olaMc = '12121212-3434-5656-7878-909090909090';
    await minecraftLogin('OlaTaczka', olaMc.replace(/-/g, ''), ola.token);
    await call('POST', '/v1/mc/link', ola.token, { uuid: olaMc });
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { prop: 'wheelbarrow' } })).body.loadout.prop, 'wheelbarrow');
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { prop: 'wheelbarrow_flowers', hat: 'tophat' } })).body.loadout.prop, 'wheelbarrow_flowers');
    // only in its own slot, and nothing else in it
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { prop: 'tophat' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { hat: 'wheelbarrow_gold' } })).body.error, 'bad_item');
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [olaMc] })).body.cosmetics[olaMc], { hat: 'tophat', prop: 'wheelbarrow_flowers' });
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { prop: '' } })).body.loadout.prop, undefined);
    const askAs = async (client: string) => (await (await fetch(`${base}/v1/cosmetics`, { headers: { Authorization: `Bearer ${ola.token}`, 'X-SlashClient': client } })).json()) as { items: { id: string; slot: string; available: boolean }[] };
    const props = (await askAs('launcher/0.9.20')).items.filter((i) => i.slot === 'prop');
    assert.deepEqual(props.map((i) => i.id), ['wheelbarrow', 'wheelbarrow_gold', 'wheelbarrow_flowers']);
    assert.ok(props.every((i) => i.available));
    assert.ok((await askAs('mod/0.9.20')).items.some((i) => i.slot === 'prop'));
    assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === 'prop'));
    assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === 'prop'));
  });

  it('tells players on the same server at once when someone changes cosmetics', async () => {
    const kasia = await login('KasiaLive');
    const bartek = await login('BartekLive');
    const obcy = await login('ObcyLive');
    const kasiaMc = 'abcdef01-2222-3333-4444-555555555555';
    await minecraftLogin('KasiaLive', kasiaMc.replace(/-/g, ''), kasia.token);
    // nobody hears anything while Kasia's game is not running
    const kasiaLive = await connect(kasia.token, { status: 'online', activity: { kind: 'server', server: 'SkyUp.pl:25565' } });
    const bartekLive = await connect(bartek.token, { status: 'online', activity: { kind: 'server', server: 'skyup.pl' } });
    const obcyLive = await connect(obcy.token, { status: 'online', activity: { kind: 'server', server: 'other.pl' } });
    await call('POST', '/v1/me', kasia.token, { cape: 'galaxy' });
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(!bartekLive.events.some((e) => e.type === 'cosmetics'));

    await call('POST', '/v1/mc/link', kasia.token, { uuid: kasiaMc });
    // her game starting: those around see what she wears at once (server 0.9.70+)
    const started = await bartekLive.waitFor((e) => e.type === 'cosmetics');
    assert.deepEqual(started.cosmetics[kasiaMc], { cape: 'galaxy' });
    bartekLive.events.length = 0;
    kasiaLive.events.length = 0;
    // a burst of changes (slots clicked through) goes out as one event, with the last state
    const before = Date.now();
    await call('POST', '/v1/me', kasia.token, { cape: 'ember' });
    await call('POST', '/v1/me', kasia.token, { loadout: { wings: 'angel', pet: 'allay' } });
    await call('POST', '/v1/me', kasia.token, { loadout: { trail: 'hearts' } });
    const got = await bartekLive.waitFor((e) => e.type === 'cosmetics');
    assert.ok(Date.now() - before < 1500);
    // the same server however it was typed; the uuids dashed (also the one an offline-mode server gives), with the whole new set
    assert.deepEqual(got.uuids, [kasiaMc, offlineUuid('KasiaLive')]);
    assert.deepEqual(got.cosmetics[offlineUuid('KasiaLive')], got.cosmetics[kasiaMc]);
    assert.deepEqual(got.cosmetics[kasiaMc], { cape: 'ember', wings: 'angel', pet: 'allay', trail: 'hearts' });
    // her own launcher too (her game shows a change made on the website at once)
    await kasiaLive.waitFor((e) => e.type === 'cosmetics' && e.cosmetics[kasiaMc].cape === 'ember');
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(bartekLive.events.filter((e) => e.type === 'cosmetics').length, 1);
    // a player on another server does not hear it
    assert.ok(!obcyLive.events.some((e) => e.type === 'cosmetics'));

    // taking everything off: an empty set
    await call('POST', '/v1/me', kasia.token, { cape: '', loadout: { wings: '', pet: '', trail: '' } });
    await bartekLive.waitFor((e) => e.type === 'cosmetics' && Object.keys(e.cosmetics[kasiaMc]).length === 0);

    // a world opened to LAN (no server address): only friends in a game hear it
    for (const l of [kasiaLive, bartekLive, obcyLive]) l.ws.close();
    await call('POST', '/v1/friends/requests', kasia.token, { handle: 'BartekLive' });
    await call('POST', `/v1/friends/requests/${kasia.user.id}/accept`, bartek.token);
    const inWorld = { status: 'online', activity: { kind: 'singleplayer' } };
    const kasiaLan = await connect(kasia.token, inWorld);
    const bartekLan = await connect(bartek.token, inWorld);
    const obcyLan = await connect(obcy.token, inWorld);
    await call('POST', '/v1/me', kasia.token, { loadout: { aura: 'souls' } });
    await bartekLan.waitFor((e) => e.type === 'cosmetics' && e.cosmetics[kasiaMc].aura === 'souls');
    await new Promise((r) => setTimeout(r, 450));
    assert.ok(!obcyLan.events.some((e) => e.type === 'cosmetics'));
    for (const l of [kasiaLan, bartekLan, obcyLan]) l.ws.close();
  });

  it('accepts at once when both sides asked', async () => {
    const x = await login('Xavier');
    const y = await login('Yvonne');
    await call('POST', '/v1/friends/requests', x.token, { handle: 'Yvonne' });
    const back = await call('POST', '/v1/friends/requests', y.token, { handle: 'Xavier' });
    assert.equal(back.body.status, 'friends');
    assert.equal(back.body.friends[0].handle, 'Xavier');
    const removed = await call('DELETE', `/v1/friends/${x.user.id}`, y.token);
    assert.equal(removed.body.friends.length, 0);
  });

  it('tells the player\'s own other devices about each change on the friends list', async () => {
    const z = await login('Zdalny');
    const w = await login('Wojtek');
    const phone = await connect(z.token);
    const told = () => phone.events.filter((e) => e.type === 'friends').length;
    const steps: [string, string, unknown?][] = [
      ['POST', '/v1/friends/requests', { handle: 'Wojtek' }],
      ['DELETE', `/v1/friends/requests/${w.user.id}`],
    ];
    for (const [method, url, body] of steps) {
      const before = told();
      assert.equal((await call(method, url, z.token, body)).status, 200, url);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(told(), before + 1, `${method} ${url}`);
    }
    // accepted, then blocked and unblocked on the computer
    await call('POST', '/v1/friends/requests', w.token, { handle: 'Zdalny' });
    await new Promise((r) => setTimeout(r, 40));
    for (const [method, url] of [['POST', `/v1/friends/requests/${w.user.id}/accept`], ['POST', `/v1/friends/${w.user.id}/block`], ['DELETE', `/v1/friends/blocked/${w.user.id}`]]) {
      const before = told();
      assert.equal((await call(method, url, z.token)).status, 200, url);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(told(), before + 1, `${method} ${url}`);
    }
    phone.ws.close();
  });

  it('keeps a blocked player from inviting again, until unblocked', async () => {
    const pest = await login('Natret');
    const me = await login('Spokojna');
    await call('POST', '/v1/friends/requests', pest.token, { handle: 'Spokojna' });
    const blocked = await call('POST', `/v1/friends/requests/${pest.user.id}/block`, me.token);
    assert.equal(blocked.status, 200);
    assert.deepEqual(blocked.body.incoming, []);
    assert.deepEqual(blocked.body.blocked.map((b: any) => b.handle), ['Natret']);
    // the request is gone for them too, and a new one does not get through
    assert.deepEqual((await call('GET', '/v1/friends', pest.token)).body.outgoing, []);
    assert.equal((await call('POST', '/v1/friends/requests', pest.token, { handle: 'Spokojna' })).body.error, 'blocked');
    assert.deepEqual((await call('GET', '/v1/friends', me.token)).body.incoming, []);
    // only a request to me can be blocked this way
    assert.equal((await call('POST', `/v1/friends/requests/${me.user.id}/block`, pest.token)).status, 404);
    // unblocked, they can invite again
    const back = await call('DELETE', `/v1/friends/blocked/${pest.user.id}`, me.token);
    assert.deepEqual(back.body.blocked, []);
    assert.equal((await call('POST', '/v1/friends/requests', pest.token, { handle: 'Spokojna' })).body.status, 'sent');
    // blocked again, and then I invite them myself: that takes the block back
    await call('POST', `/v1/friends/requests/${pest.user.id}/block`, me.token);
    assert.equal((await call('POST', '/v1/friends/requests', me.token, { handle: 'Natret' })).body.status, 'sent');
    assert.deepEqual((await call('GET', '/v1/friends', me.token)).body.blocked, []);
  });

  it('blocks a friend: no longer friends, and no invites from them until unblocked', async () => {
    const a = await login('BlokujacaA');
    const b = await login('BlokowanyB');
    await call('POST', '/v1/friends/requests', a.token, { handle: 'BlokowanyB' });
    await call('POST', `/v1/friends/requests/${a.user.id}/accept`, b.token);
    const res = await call('POST', `/v1/friends/${b.user.id}/block`, a.token);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.friends, []);
    assert.deepEqual(res.body.blocked.map((x: any) => x.handle), ['BlokowanyB']);
    assert.deepEqual((await call('GET', '/v1/friends', b.token)).body.friends, []);
    assert.equal((await call('POST', '/v1/friends/requests', b.token, { handle: 'BlokujacaA' })).body.error, 'blocked');
    // only a friend can be blocked this way
    assert.equal((await call('POST', `/v1/friends/${b.user.id}/block`, a.token)).status, 404);
  });

  it('knows which Minecraft players use SlashClient', async () => {
    const steve = '8667ba71-b85a-4004-af54-457a9734eed7';
    const alex = 'ec561538-f3fd-461d-aff5-086b22154bce';
    assert.equal((await call('POST', '/v1/mc/heartbeat', undefined, { uuid: 'nope' })).status, 400);
    assert.equal((await call('POST', '/v1/mc/heartbeat', undefined, { uuid: steve })).body.ok, true);
    const found = await call('POST', '/v1/mc/lookup', undefined, { uuids: [steve, alex, 'x'] });
    assert.deepEqual(found.body.active, [steve]);
    assert.equal((await call('POST', '/v1/mc/lookup', undefined, { uuids: 'all' })).status, 400);
  });

  it('lets one address speak for a few players at a time, not for crowds', async () => {
    const boss = await login('Tomek');
    assert.equal((await call('POST', '/v1/admin/settings', boss.token, { values: { 'security.gamePlayersPerAddress': 2 } })).status, 200);
    const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    // what this address already reported (in other tests) counts too, so a fresh pair is let in only while there is room
    let taken = 0;
    for (let i = 1; i <= 5; i++) if ((await call('POST', '/v1/mc/heartbeat', undefined, { uuid: uuid(i) })).status === 200) taken++;
    assert.ok(taken <= 2, String(taken));
    // one already in (the test before) may report again
    assert.equal((await call('POST', '/v1/mc/heartbeat', undefined, { uuid: '8667ba71-b85a-4004-af54-457a9734eed7' })).status, 200);
    assert.equal((await call('POST', '/v1/mc/heartbeat', undefined, { uuid: uuid(5) })).status, 429);
    assert.equal((await call('POST', '/v1/admin/settings', boss.token, { values: { 'security.gamePlayersPerAddress': 10 } })).status, 200);
  });

  it('rejects messages that are empty or too long', async () => {
    const p = await login('Piotr');
    const q = await login('Quinn');
    await call('POST', '/v1/friends/requests', p.token, { handle: 'Quinn' });
    await call('POST', `/v1/friends/requests/${p.user.id}/accept`, q.token);
    assert.equal((await call('POST', `/v1/messages/${q.user.id}`, p.token, { text: '   ' })).body.error, 'empty');
    assert.equal((await call('POST', `/v1/messages/${q.user.id}`, p.token, { text: 'x'.repeat(2001) })).body.error, 'too_long');
  });

  it('wears something on the face and on top of the head, each in its own slot', async () => {
    const ola = await login('OlaFace');
    const mc = '13131313-4545-6767-8989-a0a0a0a0a0a0';
    await minecraftLogin('OlaFace', mc.replace(/-/g, ''), ola.token);
    await call('POST', '/v1/mc/link', ola.token, { uuid: mc });
    // with a hat at once: they go with it (the clients hide what the hat would go through)
    const me = (await call('POST', '/v1/me', ola.token, { loadout: { face: 'sunglasses', ears: 'catears', hat: 'cap' } })).body;
    assert.deepEqual([me.loadout.face, me.loadout.ears, me.loadout.hat], ['sunglasses', 'catears', 'cap']);
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { face: 'kitsune', ears: 'unicorn' } })).body.loadout.face, 'kitsune');
    // each only in its own slot
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { face: 'catears' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { ears: 'monocle' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { hat: 'antlers' } })).body.error, 'bad_item');
    assert.deepEqual((await call('POST', '/v1/mc/lookup', undefined, { uuids: [mc] })).body.cosmetics[mc], { face: 'kitsune', ears: 'unicorn', hat: 'cap' });
    assert.equal((await call('POST', '/v1/me', ola.token, { loadout: { face: '', ears: '' } })).body.loadout.face, undefined);
    // free for everyone, only for launchers and mods from 0.9.20 on
    const askAs = async (client: string) => (await (await fetch(`${base}/v1/cosmetics`, { headers: { Authorization: `Bearer ${ola.token}`, 'X-SlashClient': client } })).json()) as { items: { id: string; slot: string; available: boolean }[] };
    const items = (await askAs('launcher/0.9.20')).items;
    assert.equal(items.filter((i) => i.slot === 'face').length, 9);
    assert.equal(items.filter((i) => i.slot === 'ears').length, 8);
    assert.ok(items.filter((i) => i.slot === 'face' || i.slot === 'ears').every((i) => i.available));
    assert.ok(!(await askAs('launcher/0.9.19')).items.some((i) => i.slot === 'face' || i.slot === 'ears'));
    assert.ok(!(await askAs('mod/0.9.19')).items.some((i) => i.slot === 'face' || i.slot === 'ears'));
  });

  it('wears the autumn scarf and the earmuffs (with a hat), free from 0.9.29 on', async () => {
    const ula = await login('UlaAutumn');
    const me = (await call('POST', '/v1/me', ula.token, { loadout: { top: 'autumnscarf', ears: 'earmuffs', hat: 'beanie' } })).body;
    assert.deepEqual([me.loadout.top, me.loadout.ears, me.loadout.hat], ['autumnscarf', 'earmuffs', 'beanie']);
    assert.equal((await call('POST', '/v1/me', ula.token, { loadout: { hat: 'earmuffs' } })).body.error, 'bad_item');
    assert.equal((await call('POST', '/v1/me', ula.token, { loadout: { ears: 'autumnscarf' } })).body.error, 'bad_item');
    const askAs = async (client: string) => (await (await fetch(`${base}/v1/cosmetics`, { headers: { Authorization: `Bearer ${ula.token}`, 'X-SlashClient': client } })).json()) as { items: { id: string; available: boolean }[] };
    const ids = ['autumnscarf', 'earmuffs'];
    for (const client of ['launcher/0.9.29', 'mod/0.9.29']) {
      const items = (await askAs(client)).items.filter((i) => ids.includes(i.id));
      assert.deepEqual(items.map((i) => [i.id, i.available]), [['autumnscarf', true], ['earmuffs', true]], client);
    }
    assert.ok(!(await askAs('launcher/0.9.28')).items.some((i) => ids.includes(i.id)));
  });

  it('sells the dragon horns, wolf and panda ears, cat paws and bunny tail from 0.9.70 on, each only in its own slot', async () => {
    const { ITEMS } = await import('../src/cosmetics.ts');
    const ids = ['catpaws', 'dragonhorns', 'wolfears', 'pandaears', 'bunnytail'];
    const items = ids.map((id) => ITEMS.find((i) => i.id === id)!);
    assert.deepEqual(items.map((i) => [i.slot, i.price, i.since]),
      [['hands', 300, '0.9.70'], ['ears', 500, '0.9.70'], ['ears', 300, '0.9.70'], ['ears', 300, '0.9.70'], ['tail', 300, '0.9.70']]);
    const ida = await login('IdaSets');
    // not bought: not wearable
    assert.equal((await call('POST', '/v1/me', ida.token, { loadout: { ears: 'wolfears' } })).body.error, 'bad_item');
    const askAs = async (client: string) => (await (await fetch(`${base}/v1/cosmetics`, { headers: { Authorization: `Bearer ${ida.token}`, 'X-SlashClient': client } })).json()) as { items: { id: string; price?: number; available: boolean }[] };
    for (const client of ['launcher/0.9.70', 'mod/0.9.70']) {
      const got = (await askAs(client)).items.filter((i) => ids.includes(i.id));
      assert.deepEqual(got.map((i) => [i.id, i.price, i.available]),
        [['catpaws', 300, false], ['dragonhorns', 500, false], ['wolfears', 300, false], ['pandaears', 300, false], ['bunnytail', 300, false]], client);
    }
    assert.ok(!(await askAs('launcher/0.9.69')).items.some((i) => ids.includes(i.id)));
  });
});

describe('LAN worlds through the relay', () => {
  /** A /v1/lan connection: its first message, then the frames it gets. */
  async function lan(first: unknown) {
    const ws = new WebSocket(base.replace('http', 'ws') + '/v1/lan');
    const got: Buffer[] = [];
    let ok = false;
    let closed: number | undefined;
    ws.on('message', (d, binary) => {
      if (binary) got.push(d as Buffer);
      else if (JSON.parse(String(d)).type === 'ok') ok = true;
    });
    ws.on('close', (code) => (closed = code));
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify(first));
    const until = async (pred: () => boolean) => {
      for (let i = 0; i < 100 && !pred(); i++) await new Promise((r) => setTimeout(r, 20));
      assert.ok(pred(), 'did not happen');
    };
    return { ws, got, isOk: () => ok, closed: () => closed, until };
  }

  it('carries a friend to a world opened to LAN, and nobody else', async () => {
    const host = await login('Lanka');
    const friend = await login('Gosc');
    const stranger = await login('Obcy');
    await call('POST', '/v1/friends/requests', host.token, { handle: 'Gosc' });
    await call('POST', `/v1/friends/requests/${host.user.id}/accept`, friend.token);
    const hostWs = await connect(host.token, { status: 'online', activity: { kind: 'singleplayer' } });
    const friendWs = await connect(friend.token, { status: 'online' });

    // not open yet: no way in
    const early = await lan({ type: 'join', token: friend.token, host: host.user.id });
    await early.until(() => early.closed() === 4003);

    hostWs.ws.send(JSON.stringify({ type: 'lan', open: true }));
    await friendWs.waitFor((e) => e.type === 'presence' && e.id === host.user.id && e.presence.lan === true);

    // a stranger is turned away even now
    const other = await lan({ type: 'join', token: stranger.token, host: host.user.id });
    await other.until(() => other.closed() === 4003);

    const joiner = await lan({ type: 'join', token: friend.token, host: host.user.id });
    const ask = await hostWs.waitFor((e) => e.type === 'lan-connect' && e.from === friend.user.id);
    // only the host may answer
    const wrong = await lan({ type: 'accept', token: friend.token, id: ask.id });
    await wrong.until(() => wrong.closed() === 4004);
    const hostSide = await lan({ type: 'accept', token: host.token, id: ask.id });
    const joiner2 = joiner;
    await joiner2.until(() => joiner2.isOk());
    await hostSide.until(() => hostSide.isOk());
    joiner2.ws.send(Buffer.from([1, 2, 3]));
    hostSide.ws.send(Buffer.from('pong'));
    await hostSide.until(() => hostSide.got.length > 0);
    await joiner2.until(() => joiner2.got.length > 0);
    assert.deepEqual([...hostSide.got[0]], [1, 2, 3]);
    assert.equal(String(joiner2.got[0]), 'pong');

    // the admin panel lists the world with the friend in it; nobody else sees the list
    const boss = await login('Tomek');
    const lanList = async () => (await call('GET', '/v1/admin/lan', boss.token)).body.worlds.filter((w: any) => w.host.id === host.user.id);
    assert.equal((await call('GET', '/v1/admin/lan', friend.token)).status, 403);
    const [world] = await lanList();
    assert.deepEqual(world.guests.map((g: any) => g.id), [friend.user.id]);
    assert.ok(world.bytesToday >= 7 && Date.now() - world.since < 60_000);

    // one side closes: so does the other
    joiner2.ws.close();
    await hostSide.until(() => hostSide.closed() !== undefined);
    assert.deepEqual((await lanList())[0].guests, []);

    // closed to LAN: friends see it, and no new way in
    hostWs.ws.send(JSON.stringify({ type: 'lan', open: false }));
    await friendWs.waitFor((e) => e.type === 'presence' && e.id === host.user.id && !e.presence.lan);
    assert.deepEqual(await lanList(), []);
    for (const c of [hostWs, friendWs]) c.ws.close();
    // the server sees them go before the test ends
    await new Promise((r) => setTimeout(r, 100));
  });

  it('closes the world when the launcher that opened it goes, though another of the host\'s stays', async () => {
    const host = await login('LanDwa');
    const friend = await login('LanWidz');
    await call('POST', '/v1/friends/requests', host.token, { handle: 'LanWidz' });
    await call('POST', `/v1/friends/requests/${host.user.id}/accept`, friend.token);
    const opener = await connect(host.token, { status: 'online', activity: { kind: 'singleplayer' } });
    const other = await connect(host.token, { status: 'online' });
    const friendWs = await connect(friend.token, { status: 'online' });
    opener.ws.send(JSON.stringify({ type: 'lan', open: true }));
    await friendWs.waitFor((e) => e.type === 'presence' && e.id === host.user.id && e.presence.lan === true);
    opener.ws.close();
    await friendWs.waitFor((e) => e.type === 'presence' && e.id === host.user.id && !e.presence.lan);
    const late = await lan({ type: 'join', token: friend.token, host: host.user.id });
    await late.until(() => late.closed() === 4003);
    for (const c of [other, friendWs]) c.ws.close();
    await new Promise((r) => setTimeout(r, 100));
  });

  it('ends a tunnel past the day\'s share of an account, and lets no new one in that day', async () => {
    const boss = await login('Tomek');
    const host = await login('LanDzien');
    const friend = await login('LanKumpel');
    await call('POST', '/v1/friends/requests', host.token, { handle: 'LanKumpel' });
    await call('POST', `/v1/friends/requests/${host.user.id}/accept`, friend.token);
    assert.equal((await call('POST', '/v1/admin/settings', boss.token, { values: { 'lan.dailyMb': 1 } })).status, 200);
    const hostWs = await connect(host.token, { status: 'online', activity: { kind: 'singleplayer' } });
    hostWs.ws.send(JSON.stringify({ type: 'lan', open: true }));
    await new Promise((r) => setTimeout(r, 100));
    const joiner = await lan({ type: 'join', token: friend.token, host: host.user.id });
    const ask = await hostWs.waitFor((e) => e.type === 'lan-connect' && e.from === friend.user.id);
    const hostSide = await lan({ type: 'accept', token: host.token, id: ask.id });
    await joiner.until(() => joiner.isOk());
    // in pieces like a game's socket reads (a frame may be at most a quarter of a MB)
    for (let i = 0; i < 15; i++) joiner.ws.send(Buffer.alloc(100 * 1024, i));
    await joiner.until(() => joiner.closed() === 4029);
    await hostSide.until(() => hostSide.closed() === 4029);
    const again = await lan({ type: 'join', token: friend.token, host: host.user.id });
    await again.until(() => again.closed() === 4029);
    assert.equal((await call('POST', '/v1/admin/settings', boss.token, { values: { 'lan.dailyMb': 20_480 } })).status, 200);
    hostWs.ws.close();
    await new Promise((r) => setTimeout(r, 100));
  });
});

describe('who may join a world open to LAN', () => {
  /** A /v1/lan join: its close reason once refused, or 'open'. */
  async function join(token: string, host: string) {
    const ws = new WebSocket(base.replace('http', 'ws') + '/v1/lan');
    let reason: string | undefined, ok = false;
    ws.on('close', (_code, why) => (reason = String(why)));
    ws.on('message', (d, binary) => { if (!binary && JSON.parse(String(d)).type === 'ok') ok = true; });
    await new Promise((r) => ws.once('open', r));
    ws.send(JSON.stringify({ type: 'join', token, host }));
    return { ws, reason: () => reason, ok: () => ok };
  }
  const until = async (f: () => unknown) => {
    for (let i = 0; i < 150 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(f());
  };

  it('keeps to the host\'s rules, asks first when told to, and lets the host\'s other game in', async () => {
    const [host, ala, olek] = [await login('LanSzef'), await login('LanAla'), await login('LanOlek')];
    for (const [f, handle] of [[ala, 'LanAla'], [olek, 'LanOlek']] as const) {
      await call('POST', '/v1/friends/requests', host.token, { handle });
      await call('POST', `/v1/friends/requests/${host.user.id}/accept`, f.token);
    }
    const rules = (body: unknown, token = host.token) => call('POST', '/v1/me/lan-rules', token, body);
    const [hostWs, alaWs, olekWs] = [await connect(host.token, { status: 'online' }), await connect(ala.token, { status: 'online' }), await connect(olek.token, { status: 'online' })];
    const accept = (id: string) => {
      const ws = new WebSocket(base.replace('http', 'ws') + '/v1/lan');
      ws.once('open', () => ws.send(JSON.stringify({ type: 'accept', token: host.token, id })));
      return ws;
    };
    const seen = async (token: string) => (await call('GET', '/v1/friends', token)).body.friends.find((f: any) => f.id === host.user.id).presence;

    // no choice made yet: all friends, not asked, as before
    assert.deepEqual((await call('GET', '/v1/me/lan-rules', host.token)).body, { rules: { mode: 'all', friends: [], ask: false, max: 0 }, world: null });
    hostWs.ws.send(JSON.stringify({ type: 'lan', open: true, world: { name: '§aMój świat', players: 1, max: 8, version: '26.3', port: 51234 } }));
    const own = await hostWs.waitFor((e) => e.type === 'lan-own' && e.world);
    assert.deepEqual([own.world.name, own.world.max], ['Mój świat', 8]);
    const p = (await alaWs.waitFor((e) => e.type === 'presence' && e.presence.lan)).presence;
    assert.deepEqual([p.world.name, p.world.players, p.world.ask, p.world.version, p.world.port], ['Mój świat', 1, false, '26.3', undefined]);

    // only the picked friend sees the world and gets in; strangers cannot be picked
    for (const bad of [{}, { mode: 'x', ask: false, max: 0 }, { mode: 'all', ask: 1, max: 0 }, { mode: 'all', ask: false, max: -1 }]) assert.equal((await rules(bad)).status, 400);
    const picked = await rules({ mode: 'some', friends: [ala.user.id, 'obcy'], ask: false, max: 0 });
    assert.deepEqual(picked.body.rules.friends, [ala.user.id]);
    await olekWs.waitFor((e) => e.type === 'presence' && e.id === host.user.id && !e.presence.lan);
    assert.equal((await seen(ala.token)).lan, true);
    assert.equal((await seen(olek.token)).lan, undefined);
    const shut = await join(olek.token, host.user.id);
    await until(() => shut.reason() === 'not_open');

    // nobody: the friend is refused, the host's own other game is not
    await rules({ mode: 'off', ask: true, max: 1 });
    const none = await join(ala.token, host.user.id);
    await until(() => none.reason() === 'not_open');
    const mine = await join(host.token, host.user.id);
    const mineSide = accept((await hostWs.waitFor((e) => e.type === 'lan-connect' && e.from === host.user.id)).id);
    await until(mine.ok);

    // asked first: nothing goes to the host's game until the answer; a refusal holds for a while
    await rules({ mode: 'all', ask: true, max: 1 });
    const asking = await join(ala.token, host.user.id);
    assert.equal((await hostWs.waitFor((e) => e.type === 'lan-ask' && e.from === ala.user.id)).name, 'LanAla');
    assert.equal((await call('POST', '/v1/me/lan-answer', olek.token, { from: ala.user.id, ok: true })).status, 404);
    assert.equal(hostWs.events.some((e: any) => e.type === 'lan-connect' && e.from === ala.user.id), false);
    assert.equal((await call('POST', '/v1/me/lan-answer', host.token, { from: ala.user.id, ok: true })).status, 200);
    const alaSide = accept((await hostWs.waitFor((e) => e.type === 'lan-connect' && e.from === ala.user.id)).id);
    await until(asking.ok);
    // one friend at once: the next is told it is full, the one inside may connect again unasked
    const full = await join(olek.token, host.user.id);
    await until(() => full.reason() === 'full');
    asking.ws.close();
    await until(() => alaSide.readyState === WebSocket.CLOSED);
    // a friend already inside is out when the rules shut them out, once blocked, and once banned
    const inside = async (who = ala) => {
      hostWs.events.length = 0;
      const j = await join(who.token, host.user.id);
      accept((await hostWs.waitFor((e) => e.type === 'lan-connect' && e.from === who.user.id)).id);
      await until(j.ok);
      return j;
    };
    await rules({ mode: 'all', ask: false, max: 1 });
    const ruled = await inside();
    await rules({ mode: 'some', friends: [olek.user.id], ask: false, max: 1 });
    await until(() => ruled.reason() === 'not_open');
    assert.equal(mine.reason(), undefined);
    await rules({ mode: 'all', ask: false, max: 1 });
    const blocked = await inside();
    assert.equal((await call('POST', `/v1/friends/${ala.user.id}/block`, host.token)).status, 200);
    await until(() => blocked.reason() === 'not_open');
    assert.equal(mine.reason(), undefined);
    await rules({ mode: 'all', ask: true, max: 1 });
    const no = await join(olek.token, host.user.id);
    await hostWs.waitFor((e) => e.type === 'lan-ask' && e.from === olek.user.id);
    await call('POST', '/v1/me/lan-answer', host.token, { from: olek.user.id, ok: false });
    await until(() => no.reason() === 'refused');
    const soon = await join(olek.token, host.user.id);
    await until(() => soon.reason() === 'refused');
    await rules({ mode: 'all', ask: false, max: 1 });
    const banned = await inside(olek);
    const boss = await login('Tomek');
    assert.equal((await call('POST', `/v1/admin/users/${olek.user.id}`, boss.token, { banned: true })).status, 200);
    await until(() => banned.reason() === 'signed out');

    for (const ws of [mine.ws, mineSide, hostWs.ws, alaWs.ws, olekWs.ws]) ws.close();
    await new Promise((r) => setTimeout(r, 100));
  });
});

describe('LAN worlds between two launchers', () => {
  it('lets a friend game talk to the host LAN world through both launchers', async () => {
    const host = await login('Gospodarz');
    const friend = await login('Kumpel');
    await call('POST', '/v1/friends/requests', host.token, { handle: 'Kumpel' });
    await call('POST', `/v1/friends/requests/${host.user.id}/accept`, friend.token);
    // the host's "LAN world": answers each line in capitals
    const world = net.createServer((s) => s.on('data', (d) => s.write(String(d).toUpperCase())));
    await new Promise<void>((r) => world.listen(0, '127.0.0.1', r));
    const worldPort = (world.address() as AddressInfo).port;

    const hostWs = await connect(host.token, { status: 'online' });
    const hostLan = new LanTunnels({ url: () => base, token: () => host.token, send: (m) => hostWs.ws.send(JSON.stringify(m)) });
    hostWs.ws.on('message', (d) => {
      const e = JSON.parse(String(d));
      if (e.type === 'lan-connect') hostLan.accept(e.id);
    });
    const friendWs = await connect(friend.token, { status: 'online' });
    hostLan.setHost(worldPort);
    await friendWs.waitFor((e) => e.type === 'presence' && e.id === host.user.id && e.presence.lan === true);

    const friendLan = new LanTunnels({ url: () => base, token: () => friend.token, send: () => {} });
    const port = await friendLan.join(host.user.id);
    const game = net.connect(port, '127.0.0.1');
    let got = '';
    game.on('data', (d) => (got += String(d)));
    // the game speaks at once, before the relay is ready: nothing is lost
    game.write('hello');
    const heard = async (want: string) => {
      for (let i = 0; i < 100 && got !== want; i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(got, want);
    };
    await heard('HELLO');
    game.write(' again');
    await heard('HELLO AGAIN');

    game.destroy();
    friendLan.stop();
    hostLan.stop();
    world.close();
    for (const c of [hostWs, friendWs]) c.ws.close();
    await new Promise((r) => setTimeout(r, 100));
  });
});
