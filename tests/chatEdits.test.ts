import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setLang } from '../src/shared/i18n';
import { addLive, canDelete, canEdit, editHint, isLoaded, mergeNewest, replaceMessage, slowDownSeconds, slowDownText, type ChatLine } from '../src/renderer/chatEdits';
import { errorCode } from '../src/main/social';
import { GameBridge } from '../src/main/bridge';

describe('messages as they come', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1 }));

  it('adds each once, and a chat nobody scrolled up keeps only its newest ones', () => {
    const chat = { messages: ids(500), more: false, loading: false };
    addLive(chat, { id: 500 }, true);
    assert.deepEqual([chat.messages.length, chat.more], [500, false]);
    addLive(chat, { id: 501 }, true);
    // the oldest went, and load again on scrolling up
    assert.deepEqual([chat.messages.length, chat.messages[0].id, chat.messages.at(-1)!.id, chat.more], [500, 2, 501, true]);
    // nothing goes from under a player reading the older ones, nor while an older page is on its way
    addLive(chat, { id: 502 }, false);
    addLive(Object.assign(chat, { loading: true }), { id: 503 }, true);
    assert.deepEqual([chat.messages.length, chat.messages[0].id], [502, 2]);
    // a chat that is not loaded stays so
    addLive(undefined, { id: 1 }, true);
  });

  it('knows a chat whose messages the player can see from one still loading or not loaded', () => {
    assert.equal(isLoaded(undefined), false);
    assert.equal(isLoaded({ messages: [], loading: true }), false);
    assert.equal(isLoaded({ messages: [], loading: false }), true);
    // an older page on its way: the newest ones are here
    assert.equal(isLoaded({ messages: ids(1), loading: true }), true);
  });
});

describe('the newest messages after a break in the connection', () => {
  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i }));
  const merged = (old: { id: number }[] | undefined, more: boolean, page: { id: number }[]) => {
    const r = mergeNewest(old && { messages: old, more }, page, 5);
    return [r.messages.map((m) => m.id).join(' '), r.more, r.joined];
  };

  it('continues what was loaded, with a live message that came during the request', () => {
    assert.deepEqual(merged([...ids(1, 6), { id: 10 }], true, ids(4, 8)), ['1 2 3 4 5 6 7 8 10', true, true]);
    assert.deepEqual(merged(ids(1, 6), false, ids(4, 8)), ['1 2 3 4 5 6 7 8', false, true]);
  });

  it('leaves no hole when more came than fits a page: the older ones load again on scrolling up', () => {
    assert.deepEqual(merged(ids(1, 6), false, ids(20, 24)), ['20 21 22 23 24', true, false]);
    // even with one of the page already here from the live events
    assert.deepEqual(merged([...ids(1, 6), { id: 23 }], false, ids(20, 24)), ['20 21 22 23 24', true, false]);
  });

  it('takes a short page as the whole conversation, and a chat not loaded yet', () => {
    assert.deepEqual(merged(ids(1, 2), false, ids(1, 3)), ['1 2 3', false, true]);
    assert.deepEqual(merged(undefined, false, ids(20, 24)), ['20 21 22 23 24', true, false]);
    assert.deepEqual(merged(undefined, false, []), ['', false, false]);
  });

  it('takes the newer version of a message changed meanwhile', () => {
    const r = mergeNewest({ messages: [{ id: 1, text: 'a' }], more: false }, [{ id: 1, text: 'b' }], 5);
    assert.deepEqual(r.messages, [{ id: 1, text: 'b' }]);
  });
});

describe('editing and deleting chat messages', () => {
  const WINDOW = 15 * 60_000;
  const now = 1_000_000_000;
  const mine = { id: 1, from: 'me', at: now - 60_000, text: 'hej' };

  it('offers editing only for one\'s own text within the window, and only when the server gave one', () => {
    assert.ok(canEdit(mine, 'me', WINDOW, now));
    assert.ok(!canEdit(mine, 'me', undefined, now), 'an older server: no editing');
    assert.ok(!canEdit(mine, 'other', WINDOW, now));
    assert.ok(!canEdit({ ...mine, at: now - WINDOW - 1 }, 'me', WINDOW, now));
    for (const extra of [{ deleted: true }, { image: { id: 'x' } }, { invite: { server: 'a' } }, { waypoint: {} }, { event: { kind: 'left' } }, { unreadable: true }]) {
      assert.ok(!canEdit({ ...mine, ...extra }, 'me', WINDOW, now), JSON.stringify(extra));
    }
    assert.equal(editHint(mine, WINDOW, now), 'jeszcze 14 min');
  });

  it('offers deleting one\'s own any time, and others\' to moderators by role', () => {
    const old = { ...mine, at: 0 };
    assert.ok(canDelete(old, 'me', WINDOW));
    assert.ok(!canDelete(old, 'me', undefined));
    assert.ok(!canDelete({ ...old, deleted: true }, 'me', WINDOW));
    assert.ok(!canDelete({ ...old, event: { kind: 'created' } }, 'me', WINDOW));
    const theirs = { ...old, from: 'ala' };
    assert.ok(!canDelete(theirs, 'me', WINDOW));
    assert.ok(canDelete(theirs, 'me', WINDOW, 'all', 'officer'));
    // a clan officer: plain members and those who left, not the owner or other officers
    assert.ok(canDelete(theirs, 'me', WINDOW, 'members', 'member'));
    assert.ok(canDelete(theirs, 'me', WINDOW, 'members', undefined));
    assert.ok(!canDelete(theirs, 'me', WINDOW, 'members', 'officer'));
    assert.ok(!canDelete(theirs, 'me', WINDOW, 'members', 'owner'));
  });

  it('puts the new version in place, keeping a picture an edit does not repeat', () => {
    const list: ChatLine[] = [{ ...mine }, { id: 2, from: 'me', at: now, text: 'b', image: { id: 'p' } }];
    const edited = replaceMessage(list, { id: 1, from: 'me', at: mine.at, text: 'nowy', editedAt: now });
    assert.equal(edited[0].text, 'nowy');
    assert.equal(edited[0].editedAt, now);
    assert.equal(edited[1], list[1]);
    assert.deepEqual(replaceMessage(list, { id: 2, from: 'me', at: now, text: 'b' })[1].image, { id: 'p' });
    assert.equal(replaceMessage(list, { id: 2, from: 'me', at: now, text: '', deleted: true })[1].image, undefined);
    // one this list does not have: nothing added
    assert.equal(replaceMessage(list, { id: 9, from: 'me', at: now, text: 'x' }).length, 2);
  });

  it('says how long to wait after too many messages in a row', () => {
    assert.equal(errorCode({ error: 'slow_down', retryAfter: 7 }, 429), 'slow_down:7');
    assert.equal(errorCode({ error: 'slow_down' }, 429), 'slow_down');
    assert.equal(errorCode({ error: 'rate_limited', retryAfter: 7 }, 429), 'rate_limited');
    // a community channel's slow mode (server 0.9.27+): up to an hour
    assert.equal(errorCode({ error: 'slow_mode', retryAfter: 3600 }, 429), 'slow_mode:3600');
    assert.equal(errorCode({ error: 'slow_mode' }, 429), 'slow_mode');

    assert.equal(errorCode({}, 502), 'http_502');
    assert.equal(slowDownSeconds('slow_down:7'), 7);
    assert.equal(slowDownSeconds('slow_down'), 5);
    assert.equal(slowDownSeconds('rate_limited'), undefined);
    setLang('pl');
    assert.equal(slowDownText(7), 'Zwolnij trochę — możesz pisać za 7 s.');
    setLang('en');
    assert.equal(slowDownText(7), 'Slow down a little — you can write again in 7 s.');
    setLang('pl');
  });

  it('lets the game edit and delete through the bridge, and passes the events on', async () => {
    const calls: string[] = [];
    const bridge = new GameBridge({ call: async (method, path) => (calls.push(`${method} ${path}`), { ok: true }), state: () => ({}) });
    const { url, key } = await bridge.start();
    const req = (path: string, method: string) => fetch(url + path, { method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{"text":"x"}' : undefined });
    try {
      assert.equal((await req('/v1/messages/abc/12/edit', 'POST')).status, 200);
      assert.equal((await req('/v1/messages/abc/12', 'DELETE')).status, 200);
      assert.equal((await req('/v1/groups/g1/messages/12/edit', 'POST')).status, 200);
      assert.equal((await req('/v1/groups/g1/messages/12', 'DELETE')).status, 200);
      assert.equal((await req('/v1/groups/g1', 'DELETE')).status, 403);
      assert.equal((await req('/v1/messages/abc/x/edit', 'POST')).status, 403);
      assert.deepEqual(calls, ['POST /v1/messages/abc/12/edit', 'DELETE /v1/messages/abc/12', 'POST /v1/groups/g1/messages/12/edit', 'DELETE /v1/groups/g1/messages/12']);
      for (const type of ['message-edit', 'message-delete', 'group-message-edit', 'group-message-delete']) bridge.push({ type, message: { id: 1 } });
      const events = await (await fetch(`${url}/events?after=0`, { headers: { Authorization: `Bearer ${key}` } })).json() as { events: { type: string }[] };
      assert.deepEqual(events.events.map((e) => e.type), ['message-edit', 'message-delete', 'group-message-edit', 'group-message-delete']);
    } finally {
      bridge.stop();
    }
  });
});
