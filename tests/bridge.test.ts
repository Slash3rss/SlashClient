import assert from 'node:assert/strict';
import net from 'node:net';
import { describe, it } from 'node:test';
import { GameBridge } from '../src/main/bridge';

describe('game bridge', () => {
  it('puts a letter cut between two chunks together', async () => {
    let got: unknown;
    const bridge = new GameBridge({ call: async (_m, _p, body) => ((got = body), {}), state: () => ({}) });
    const { url, key } = await bridge.start();
    const body = Buffer.from(JSON.stringify({ text: 'zażółć' }));
    const cut = body.indexOf('ż') + 1;
    const socket = net.connect(Number(new URL(url).port), '127.0.0.1');
    socket.write(`POST /v1/messages/abc HTTP/1.1\r\nHost: x\r\nConnection: close\r\nAuthorization: Bearer ${key}\r\nContent-Length: ${body.length}\r\n\r\n`);
    socket.write(body.subarray(0, cut));
    await new Promise((r) => setTimeout(r, 100));
    socket.write(body.subarray(cut));
    await new Promise((r) => socket.resume().on('close', r));
    bridge.stop();
    assert.deepEqual(got, { text: 'zażółć' });
  });

  it('needs the key, passes only friends and messages, and streams events', async () => {
    const calls: string[] = [];
    const bridge = new GameBridge({
      call: async (method, path, body) => {
        calls.push(`${method} ${path} ${body ? JSON.stringify(body) : ''}`.trim());
        return { ok: true };
      },
      state: () => ({ signedIn: true, user: { name: 'Slash3rss' } }),
      copyImage: async (file) => {
        if (!file.endsWith('/screenshots/a.png')) throw new Error('not_a_screenshot');
        calls.push(`copy ${file}`);
      },
    });
    const { url, key } = await bridge.start();
    const req = (path: string, init: RequestInit = {}, k = key) =>
      fetch(url + path, { ...init, headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' } });

    assert.equal((await req('/v1/friends', {}, 'wrong')).status, 401);
    assert.equal((await req('/v1/friends')).status, 200);
    assert.equal((await req('/v1/messages/abc', { method: 'POST', body: JSON.stringify({ text: 'hej' }) })).status, 200);
    assert.equal((await req('/v1/me')).status, 200);
    assert.equal((await req('/v1/auth/logout', { method: 'POST' })).status, 403);
    assert.equal((await req('/v1/friends/x', { method: 'DELETE' })).status, 403);
    assert.equal((await req('/clipboard/image', { method: 'POST', body: JSON.stringify({ path: '/x/screenshots/a.png' }) })).status, 200);
    assert.equal((await req('/clipboard/image', { method: 'POST', body: JSON.stringify({ path: '/etc/passwd' }) })).status, 403);
    // invites, emotes and cosmetics go through; other changes to the account do not
    assert.equal((await req('/v1/invites/abc', { method: 'POST', body: JSON.stringify({ server: 'skyup.pl' }) })).status, 200);
    assert.equal((await req('/v1/mc/emote', { method: 'POST', body: JSON.stringify({ emote: 'wave' }) })).status, 200);
    assert.equal((await req('/v1/me', { method: 'POST', body: JSON.stringify({ character: 'abc', cape: 'gold', loadout: { pet: 'bee' } }) })).status, 200);
    assert.equal((await req('/v1/me', { method: 'POST', body: JSON.stringify({ showServer: false }) })).status, 403);
    assert.equal((await req('/v1/cosmetics')).status, 200);
    assert.equal((await req('/v1/achievements')).status, 200);
    assert.equal((await req('/v1/achievements/someone')).status, 403);
    assert.deepEqual(calls, ['GET /v1/friends', 'POST /v1/messages/abc {"text":"hej"}', 'GET /v1/me', 'copy /x/screenshots/a.png',
      'POST /v1/invites/abc {"server":"skyup.pl"}', 'POST /v1/mc/emote {"emote":"wave"}',
      'POST /v1/me {"character":"abc","cape":"gold","loadout":{"pet":"bee"}}', 'GET /v1/cosmetics', 'GET /v1/achievements']);
    // the state says which events this launcher passes on (the HUD asks less often when cosmetics come live)
    const state = await (await req('/state')).json();
    assert.deepEqual({ ...state, events: undefined }, { signedIn: true, user: { name: 'Slash3rss' }, events: undefined });
    assert.ok(state.events.includes('cosmetics') && !state.events.includes('login'));

    // a waiting poll wakes up on the next event; launcher-only events are not passed on
    const poll = req('/events?after=0').then((r) => r.json());
    await new Promise((r) => setTimeout(r, 50));
    bridge.push({ type: 'login', url: 'secret' });
    bridge.push({ type: 'message', message: { text: 'cześć' } });
    bridge.push({ type: 'join', server: 'skyup.pl' });
    bridge.push({ type: 'emote', uuid: 'u', emote: 'gg' });
    bridge.push({ type: 'achievement', achievement: { id: 'hours_100' } });
    const cosmetics = { type: 'cosmetics', uuids: ['abcdef01-2222-3333-4444-555555555555'], cosmetics: { 'abcdef01-2222-3333-4444-555555555555': { cape: 'ember', pet: 'allay' } } };
    bridge.push(cosmetics);
    const got = await poll;
    const types = got.events.map((e: { type: string }) => e.type);
    assert.equal(types[0], 'message');
    assert.ok(!types.includes('login'));
    assert.ok(types.includes('achievement'));
    // a change of cosmetics reaches the game whole, with the new set
    const { seq: _seq, ...passed } = got.events.find((e: { type: string }) => e.type === 'cosmetics');
    assert.deepEqual(passed, cosmetics);
    assert.deepEqual(bridge.jvmArgs(), [`-Dslashclient.bridge=${url}`, `-Dslashclient.bridgeKey=${key}`]);
    bridge.stop();
  });

  it('lets the game read and write communities\' chat, not manage them', async () => {
    const calls: string[] = [];
    const bridge = new GameBridge({ call: async (method, path) => (calls.push(`${method} ${path}`), { ok: true }), state: () => ({}) });
    const { url, key } = await bridge.start();
    const req = (path: string, method = 'GET') => fetch(url + path, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
    const ok = ['/v1/communities/mine', '/v1/communities/c1/channels/g1/messages?limit=50', '/v1/communities/c1/members?limit=50'];
    for (const p of ok) assert.equal((await req(p)).status, 200, p);
    for (const p of ['/v1/communities/c1/channels/g1/messages', '/v1/communities/c1/channels/g1/read', '/v1/communities/c1/channels/g1/messages/5/edit', '/v1/communities/c1/channels/g1/messages/5/report', '/v1/communities/c1/channels/g1/messages/5/reactions', '/v1/communities/c1/notify']) assert.equal((await req(p, 'POST')).status, 200, p);
    assert.equal((await req('/v1/communities/c1/channels/g1/messages/5', 'DELETE')).status, 200);
    // managing stays in the launcher
    for (const p of ['/v1/communities', '/v1/communities/c1/settings', '/v1/communities/c1/channels/g1/messages/5/pin', '/v1/communities/c1/channels/g1/slowmode',
 '/v1/communities/c1/bans', '/v1/communities/c1/members/u/role', '/v1/communities/c1/join']) assert.equal((await req(p, 'POST')).status, 403, p);
    assert.equal((await req('/v1/communities/c1', 'DELETE')).status, 403);
    assert.equal((await req('/v1/communities/discover')).status, 403);
    bridge.push({ type: 'community-message', message: { text: 'hej' } });
    bridge.push({ type: 'communities', id: 'c1' });
    const got = await (await req('/events?after=0')).json();
    assert.deepEqual(got.events.map((e: { type: string }) => e.type), ['community-message', 'communities']);
    // a garbled `after` reads as 0: the events come at once instead of after a 25-second wait
    const garbled = await (await req('/events?after=abc')).json();
    assert.equal(garbled.events.length, 2);
    bridge.stop();
  });

  it('hands the game its own session for renewal, only with the key', async () => {
    type Answer = Awaited<ReturnType<NonNullable<ConstructorParameters<typeof GameBridge>[0]['session']>>>;
    const asked: boolean[] = [];
    const uuids: (string | undefined)[] = [];
    let answer: Answer = { type: 'msa', name: 'Steve', uuid: 'u-1', accessToken: 'fake.jwt.token', xuid: '1', expiresAt: 123 };
    const bridge = new GameBridge({
      call: async () => ({}),
      state: () => ({}),
      session: async (force, uuid) => {
        asked.push(force);
        uuids.push(uuid);
        if (force && answer?.type === 'msa') throw new Error('Sesja Microsoft wygasła');
        return answer;
      },
    });
    const { url, key } = await bridge.start();
    const req = (path: string, k = key) => fetch(url + path, { headers: { Authorization: `Bearer ${k}` } });
    assert.equal((await req('/session', 'wrong')).status, 401);
    assert.deepEqual(await (await req('/session')).json(), answer);
    // a server refused the session: the launcher is told to renew now, and its failure reaches the game
    const failed = await req('/session?force=1');
    assert.equal(failed.status, 502);
    assert.match((await failed.json()).error, /wygasła/);
    assert.equal((await req('/session?force=2')).status, 403);
    assert.equal((await req('/session/x')).status, 403);
    answer = { type: 'offline' };
    assert.deepEqual(await (await req('/session')).json(), { type: 'offline' });
    // no game started by this launcher
    answer = undefined;
    assert.equal((await req('/session')).status, 404);
    assert.deepEqual(asked, [false, true, false, false]);
    // a game says which player it is (two games on two accounts); anything but a UUID is not passed on
    answer = { type: 'offline' };
    const as = (account: string) => fetch(url + '/session', { headers: { Authorization: `Bearer ${key}`, 'X-SlashClient-Account': account } });
    await as('11111111-2222-3333-4444-555555555555');
    await as('../accounts');
    assert.deepEqual(uuids, [undefined, undefined, undefined, undefined, '11111111-2222-3333-4444-555555555555', undefined]);
    bridge.stop();

    // a launcher without the option: the game keeps its token as before
    const plain = new GameBridge({ call: async () => ({}), state: () => ({}) });
    const p = await plain.start();
    assert.equal((await fetch(p.url + '/session', { headers: { Authorization: `Bearer ${p.key}` } })).status, 404);
    plain.stop();
  });

  it('tells which game a window or a tab list status is of (two games share it)', async () => {
    const windows: unknown[] = [];
    const statuses: unknown[] = [];
    const bridge = new GameBridge({
      call: async () => ({}),
      state: () => ({}),
      gameWindow: (game, w) => windows.push([game, w]),
      gameStatus: (status, game) => statuses.push([status?.server ?? null, game ?? null]),
    });
    const { url, key } = await bridge.start();
    const post = (path: string, body: unknown, game?: string) => fetch(url + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(game ? { 'X-SlashClient-Game': game } : {}) },
    });
    assert.equal((await post('/window', { focused: true }, 'prof-1')).status, 200);
    assert.equal((await post('/window', { show: false }, 'prof-2')).status, 200);
    // without saying which game, or with a wrong value: refused
    assert.equal((await post('/window', { focused: true })).status, 400);
    assert.equal((await post('/window', { show: 'no' }, 'prof-1')).status, 400);
    assert.equal((await post('/window', { focused: true }, '../x')).status, 400);
    assert.deepEqual(windows, [['prof-1', { focused: true, show: undefined }], ['prof-2', { focused: undefined, show: false }]]);
    // a HUD from before 0.9.74 sends its status without the game
    assert.equal((await post('/status', { server: 'skyup.pl' }, 'prof-1')).status, 200);
    assert.equal((await post('/status', { server: 'hypixel.net' })).status, 200);
    assert.deepEqual(statuses, [['skyup.pl', 'prof-1'], ['hypixel.net', null]]);
    bridge.stop();
  });

  it('shows the game\'s desktop notifications, plain and short', async () => {
    const shown: unknown[] = [];
    const bridge = new GameBridge({ call: async () => ({}), state: () => ({}), notify: (title, body) => shown.push([title, body]) });
    const { url, key } = await bridge.start();
    const post = (body: unknown) => fetch(url + '/notify', { method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } });
    assert.equal((await post({ title: 'Umiejętność gotowa', body: 'Nawałnica – możesz jej znów użyć' })).status, 200);
    assert.equal((await post({ title: '', body: 'x' })).status, 400);
    assert.equal((await post({ title: 'x'.repeat(101), body: 'x' })).status, 400);
    assert.equal((await post({ title: 'x', body: 5 })).status, 400);
    assert.deepEqual(shown, [['Umiejętność gotowa', 'Nawałnica – możesz jej znów użyć']]);
    bridge.stop();
    // a launcher without it: the game hears "not here" and stops asking
    const plain = new GameBridge({ call: async () => ({}), state: () => ({}) });
    const p = await plain.start();
    assert.equal((await fetch(p.url + '/notify', { method: 'POST', body: '{"title":"a","body":"b"}', headers: { Authorization: `Bearer ${p.key}` } })).status, 404);
    plain.stop();
  });
});
