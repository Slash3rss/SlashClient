import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
import { messageKey, newDeviceKey, rewrap } from '../../src/main/chatCrypto.ts';

// The phone app's open conversation (web/app/chat.js) and its key (e2e.js), with just enough of a
// browser around them: a small DOM, a storage and a server that answers from `pages`.

class FakeNode {
  kids: (FakeNode | string)[] = [];
  parentElement?: FakeNode;
  dataset = {};
  style = {};
  className = '';
  scrollHeight = 0;
  scrollTop = 0;
  clientHeight = 0;
  classList = { add() {}, remove() {}, toggle() {} };
  own = '';
  set textContent(v: string) {
    this.own = String(v);
    this.kids = [];
  }
  get textContent(): string {
    return this.own + this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join('');
  }
  append(...nodes: (FakeNode | string)[]) {
    for (const k of nodes) {
      if (k instanceof FakeNode) k.parentElement = this;
      this.kids.push(k);
    }
  }
  replaceChildren(...nodes: (FakeNode | string)[]) {
    this.textContent = '';
    this.append(...nodes);
  }
  attrs: Record<string, string> = {};
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
  }
  on: Record<string, (e?: unknown) => void> = {};
  addEventListener(type: string, fn: () => void) {
    this.on[type] = fn;
  }
  focus() {}
  remove() {}
  querySelector() {
    return new FakeNode();
  }
}

const g = globalThis as any;
const web = new URL('../web/app/', import.meta.url);
const calls: string[] = [];
/** Every element the app made. */
const made: FakeNode[] = [];
const GIF = { kind: 'gif', id: 'kot', title: 'kot', w: 200, h: 100, preview: 'https://media.giphy.com/a.webp', full: 'https://media.giphy.com/f.webp' };
const pages: Record<string, unknown[]> = {};
const keys: Record<string, { device: string; publicKey: string }> = {};
const stored = new Map<string, unknown>();
/** What the fake browser and server do next. */
const now = { visible: 'visible', keysMs: 0, readFails: 0, revoked: false, groupSenders: undefined as Record<string, string[]> | undefined, wraps: [] as unknown[], gifStatus: 200, gifProxy: true };
let onVisible = () => {};
let chat: any, e2e: any, crypto_: any, phoneKey: any, ala: any;

before(async () => {
  g.Node = FakeNode;
  g.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  g.document = {
    get visibilityState() { return now.visible; }, createElement: () => made[made.push(new FakeNode()) - 1], body: new FakeNode(), querySelector: () => new FakeNode(),
    addEventListener: (type: string, fn: () => void) => { if (type === 'visibilitychange') onVisible = fn; },
  };
  g.addEventListener = () => {};
  g.matchMedia = () => ({ matches: false });
  const request = (run: () => unknown) => {
    const r: any = {};
    queueMicrotask(() => {
      try {
        r.result = run();
        r.onsuccess?.();
      } catch (err) {
        r.error = err;
        r.onerror?.();
      }
    });
    return r;
  };
  g.indexedDB = { open: () => request(() => ({ transaction: () => {
    const tx: any = { objectStore: () => ({
      get: (key: string) => request(() => {
        if (now.readFails > 0) {
          now.readFails--;
          throw new Error('storage');
        }
        return stored.get(key);
      }),
      put: (value: unknown, key: string) => { stored.set(key, value); queueMicrotask(() => tx.oncomplete?.()); },
    }) };
    return tx;
  } })) };
  g.fetch = async (at: string, init: { method: string }) => {
    calls.push(`${init.method} ${at}`);
    let status = 200;
    let body: unknown = {};
    if (at.startsWith('/v1/keys/')) {
      await new Promise((r) => setTimeout(r, now.keysMs));
      const k = keys[at.slice('/v1/keys/'.length)];
      body = { keys: k ? [{ device: k.device, pub: k.publicKey }] : [] };
    } else if (at.endsWith('/g1/keys')) body = { keys: [], ...(now.groupSenders ? { senders: now.groupSenders } : {}) };
    else if (at === '/v1/keys' && now.revoked) {
      status = 403;
      body = { error: 'device_revoked' };
    } else if (at.includes('/wraps')) body = { wraps: now.wraps.splice(0) };
    else if (at === '/v1/gifs') {
      status = now.gifStatus;
      body = { enabled: true, provider: 'giphy', proxy: now.gifProxy };
    }
    else if (at.startsWith('/v1/gifs/search')) body = { provider: 'giphy', results: [GIF] };
    else if (at.includes('?limit=')) body = { messages: pages[at.split('?')[0]] ?? [], canPost: true };
    return new Response(JSON.stringify(body), { status });
  };
  crypto_ = await import(String(new URL('crypto.js', web)));
  e2e = await import(String(new URL('e2e.js', web)));
  chat = await import(String(new URL('chat.js', web)));
  phoneKey = await crypto_.newDeviceKey(false);
  ala = await crypto_.newDeviceKey(false);
  keys.me = phoneKey;
  keys.ala = ala;
  stored.set('chat:me', phoneKey);
  await e2e.startKeys('me');
});

const root = () => new FakeNode();
const info = (more = {}) => ({ title: 'T', me: 'me', onRead() {}, ...more });
const CHANNEL = '/v1/communities/c/channels/g/messages';
const line = (id: number, text: string, more = {}) => ({ id, from: 'ola', text, at: 1_800_000_000_000 + id, channel: 'g', ...more });

describe('the phone app: the open conversation', () => {
  it('an old message deleted or edited elsewhere is not added below the newest', async () => {
    const view = root();
    pages[CHANNEL] = [line(199, 'PRZEDOSTATNIA'), line(200, 'NAJNOWSZA')];
    await chat.openChat(view, 'community', 'c', 'g', info());
    await chat.onEvent({ type: 'community-message-delete', message: line(5, '', { deleted: true }) });
    await chat.onEvent({ type: 'community-message-edit', message: line(6, 'STARA') });
    assert.ok(!/usunięta|STARA|deleted/i.test(view.textContent), view.textContent);
    // one that is shown does change
    await chat.onEvent({ type: 'community-message-edit', message: line(199, 'POPRAWIONA') });
    assert.match(view.textContent, /POPRAWIONA.*NAJNOWSZA/s);
  });

  it('a message opened after the player went to another chat stays out of it', async () => {
    now.keysMs = 60;
    const text = await crypto_.encrypt('SEKRET ALI', ala, [{ device: phoneKey.device, pub: phoneKey.publicKey }], 'ala|me');
    await chat.openChat(root(), 'dm', 'ala', undefined, info());
    e2e.keysChanged('ala');
    const came = chat.onEvent({ type: 'message', message: { id: 9, from: 'ala', to: 'me', text, at: 1 } });
    const view = root();
    await chat.openChat(view, 'dm', 'ola', undefined, info());
    calls.length = 0;
    assert.equal(await came, false, 'counted as unread for Ala');
    assert.ok(!view.textContent.includes('SEKRET'), view.textContent);
    assert.deepEqual(calls.filter((c) => c.startsWith('POST')), [], 'Ola\'s chat is not marked as read');
    now.keysMs = 0;
  });

  it('after a reconnect shows what came meanwhile, in order and once', async () => {
    const view = root();
    pages[CHANNEL] = [line(1, 'PIERWSZA'), line(2, 'DRUGA')];
    await chat.openChat(view, 'community', 'c', 'g', info());
    pages[CHANNEL] = [line(2, 'DRUGA'), line(3, 'TRZECIA'), line(4, 'CZWARTA')];
    await chat.catchUp();
    assert.match(view.textContent, /PIERWSZA.*DRUGA.*TRZECIA.*CZWARTA/s);
    assert.equal(view.textContent.split('DRUGA').length, 2);
    // more than a page came: no gap between the old ones and the new
    pages[CHANNEL] = Array.from({ length: 40 }, (_, i) => line(100 + i, `NOWA${i}`));
    await chat.catchUp();
    assert.ok(!view.textContent.includes('CZWARTA') && view.textContent.includes('NOWA0'));
    // the same when a live one comes before the page does
    pages[CHANNEL] = Array.from({ length: 40 }, (_, i) => line(300 + i, `DALEJ${i}`));
    const page = chat.catchUp();
    await chat.onEvent({ type: 'community-message', message: line(340, 'NA ŻYWO') });
    await page;
    assert.ok(!view.textContent.includes('NOWA39'), 'no gap before the page');
    assert.match(view.textContent, /DALEJ0.*DALEJ39.*NA ŻYWO/s);
  });

  it('the history handed over is opened in place, and what is being written stays', async () => {
    const launcher = newDeviceKey();
    // two messages from before this phone had a key; only the newer one is on the page read again
    const sealed = async (id: number, text: string) => ({ id, from: 'ala', to: 'me', at: id, text: await crypto_.encrypt(text, ala, [{ device: launcher.device, pub: launcher.publicKey }], 'ala|me') });
    const old = await sealed(1, 'DAWNA'), last = await sealed(2, 'OSTATNIA');
    const view = root();
    pages['/v1/messages/ala'] = [old, last];
    made.length = 0;
    await chat.openChat(view, 'dm', 'ala', undefined, info());
    assert.ok(!/DAWNA|OSTATNIA/.test(view.textContent));
    const input = made.find((n) => n.on.input) as any;
    input.value = 'piszę wła';
    now.wraps = [old, last].map((m, i) => ({ kind: 'm', id: m.id, field: 'text', seq: i + 1,
      ...rewrap(messageKey(m.text, launcher, 'ala|me')!, launcher, { device: phoneKey.device, pub: phoneKey.publicKey }, 'ala|me') }));
    assert.equal(await e2e.wrapsChanged(), 2);
    pages['/v1/messages/ala'] = [last];
    await chat.catchUp();
    assert.match(view.textContent, /DAWNA.*OSTATNIA/s);
    assert.equal(input.value, 'piszę wła');
  });

  it('a GIF picked goes to the chat its picker was opened in', async () => {
    pages[CHANNEL] = [];
    await chat.openChat(root(), 'community', 'c', 'g', info());
    made.findLast((n) => n.own === 'GIF')!.on.click();
    await new Promise((r) => setTimeout(r, 20));
    // a notification tapped over the picker
    pages['/v1/communities/c/channels/inny/messages'] = [];
    await chat.openChat(root(), 'community', 'c', 'inny', info());
    calls.length = 0;
    made.findLast((n) => n.className === 'gif-item')!.on.click({ currentTarget: {} });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(calls.filter((c) => c.startsWith('POST')), [`POST ${CHANNEL}`]);
  });

  it('what came while the app was hidden is read when the player is back', async () => {
    pages[CHANNEL] = [line(1, 'PIERWSZA')];
    await chat.openChat(root(), 'community', 'c', 'g', info());
    now.visible = 'hidden';
    calls.length = 0;
    await chat.onEvent({ type: 'community-message', message: line(2, 'W TLE') });
    onVisible();
    assert.deepEqual(calls, []);
    now.visible = 'visible';
    onVisible();
    assert.deepEqual(calls, ['POST /v1/communities/c/channels/g/read']);
    onVisible();
    assert.equal(calls.length, 1);
  });
});

describe('the phone app: live messages', () => {
  it('one waiting for its sender\'s keys keeps its place, and its deletion is not lost', async () => {
    const ola = await crypto_.newDeviceKey(false);
    const sealed = async (id: number, from: string, key: unknown, text: string) => ({
      id, group: 'g1', from, at: id, text: await crypto_.encrypt(text, key, [{ device: phoneKey.device, pub: phoneKey.publicKey }], crypto_.groupAad('g1', from)),
    });
    const view = root();
    pages['/v1/groups/g1/messages'] = [];
    now.groupSenders = { ala: [ala.publicKey] };
    e2e.groupsChanged();
    await chat.openChat(view, 'group', 'g1', undefined, info());
    await chat.onEvent({ type: 'group-message', message: await sealed(1, 'ala', ala, 'START') });
    // Ola writes from a device this phone has not seen: her keys are asked for first
    now.groupSenders = { ala: [ala.publicKey], ola: [ola.publicKey] };
    const messages = [await sealed(2, 'ola', ola, 'PYTANIE'), await sealed(3, 'ala', ala, 'ODPOWIEDZ'), await sealed(4, 'ola', ola, 'SKASOWANA')];
    const answers = g.fetch;
    g.fetch = async (at: string, init: unknown) => {
      if (at.endsWith('/keys')) await new Promise((r) => setTimeout(r, 60));
      return answers(at, init);
    };
    await new Promise((r) => setTimeout(r, 2100));
    await Promise.all([
      ...messages.map((message) => chat.onEvent({ type: 'group-message', message })),
      chat.onEvent({ type: 'group-message-delete', message: { id: 4, group: 'g1', from: 'ola', at: 4, text: '', deleted: true } }),
    ]);
    g.fetch = answers;
    now.groupSenders = undefined;
    e2e.groupsChanged();
    assert.match(view.textContent, /START.*PYTANIE.*ODPOWIEDZ/s);
    assert.ok(!view.textContent.includes('SKASOWANA'), view.textContent);
  });
});

/** One function of main.js on its own (the file starts the whole app when it is loaded), with what it uses given. */
const alone = (name: string, uses: Record<string, unknown>) => {
  const src = readFileSync(new URL('main.js', web), 'utf8').replaceAll('\r\n', '\n');
  const at = src.indexOf(`async function ${name}(`);
  return new Function(...Object.keys(uses), `${src.slice(at, src.indexOf('\n}\n', at) + 2)}; return ${name};`)(...Object.values(uses));
};

describe('the phone app: connection lost for a moment', () => {
  it('does not end a sign-in, a refusal does', async () => {
    const { ApiError } = await import(String(new URL('api.js', web)));
    const token = { got: '', set(v: string) { this.got = v; } };
    const run = (answers: unknown[]) => alone('signInWith', {
      window: { open: () => ({ location: {}, close() {} }) }, loginCode: () => ({}), ApiError, token, setTimeout: (fn: () => void) => queueMicrotask(fn),
      api: async (method: string) => {
        const next = method === 'POST' ? { state: 's', url: 'https://x' } : answers.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    })('discord');
    await run([{ pending: true }, new ApiError('offline', 0), new ApiError('http_502', 502), { token: 'T' }]);
    assert.equal(token.got, 'T');
    await assert.rejects(run([new ApiError('provider_denied', 400), { token: 'T2' }]), /provider_denied/);
  });

  it('asks for the history handed over meanwhile before it opens the locked messages again', async () => {
    const order: string[] = [];
    const step = (name: string) => async () => { order.push(name); };
    await alone('onEvent', {
      S: { me: {} }, loadFriends: step('friends'), loadGroups: step('groups'), loadClan: step('clan'), loadCommunities: step('communities'),
      wrapsChanged: step('wraps'), catchUp: step('catchUp'), redraw() {}, chatEvent() {},
    })({ type: 'ready', me: {} });
    assert.ok(order.includes('wraps') && order.at(-1) === 'catchUp', order.join());
  });
});

describe('the phone app: its key', () => {
  it('a group message sealed with a key that is not its sender\'s says so', async () => {
    const eve = await crypto_.newDeviceKey(false);
    const sealed = (k: unknown) => crypto_.encrypt('hej', k, [{ device: phoneKey.device, pub: phoneKey.publicKey }], crypto_.groupAad('g1', 'ala2'));
    const open = async (k: unknown) => e2e.openGroup({ id: 1, group: 'g1', from: 'ala2', text: await sealed(k) });
    // an older server cannot tell: shown as before
    assert.equal((await open(eve)).unverified, undefined);
    e2e.groupsChanged();
    now.groupSenders = { ala2: [ala.publicKey] };
    assert.equal((await open(ala)).text, 'hej');
    const forged = await open(eve);
    assert.equal(forged.unverified, true);
    assert.ok(forged.text.endsWith('hej') && forged.text !== 'hej');
    now.groupSenders = undefined;
    e2e.groupsChanged();
  });

  it('keys that never come hold up only their own message, and not for good', async () => {
    const real = g.fetch;
    const timeout = AbortSignal.timeout;
    const eve = await crypto_.newDeviceKey(false);
    const text = await crypto_.encrypt('hej', eve, [{ device: phoneKey.device, pub: phoneKey.publicKey }], crypto_.groupAad('g1', 'nowy'));
    const view = root();
    pages['/v1/groups/g1/messages'] = [];
    await chat.openChat(view, 'group', 'g1', undefined, info());
    e2e.groupsChanged();
    AbortSignal.timeout = () => timeout.call(AbortSignal, 100);
    g.fetch = (at: string, init: { method: string; signal?: AbortSignal }) => (at.endsWith('/g1/keys')
      ? new Promise((_, no) => init.signal?.addEventListener('abort', () => no(init.signal!.reason))) : real(at, init));
    const slept = (ms: number) => new Promise((r) => setTimeout(r, ms, 'stuck'));
    try {
      const own = chat.onEvent({ type: 'group-message', message: { id: 2, group: 'g1', from: 'nowy', at: 2, text } });
      const other = chat.onEvent({ type: 'message', message: { id: 50, from: 'ala', to: 'me', at: 3, text: 'hej' } });
      assert.equal(await Promise.race([other, slept(50)]), false, 'counted as unread at once');
      assert.equal(await Promise.race([own, slept(3000)]), true);
      assert.match(view.textContent, /hej/);
      // still waiting in this chat while the player is in another one already: that one does not wait along
      e2e.groupsChanged();
      const stuck = chat.onEvent({ type: 'group-message', message: { id: 3, group: 'g1', from: 'nowy', at: 4, text } });
      await slept(5);
      const next = root();
      pages[CHANNEL] = [];
      await chat.openChat(next, 'community', 'c', 'g', info());
      AbortSignal.timeout = () => timeout.call(AbortSignal, 5000);
      assert.equal(await Promise.race([chat.onEvent({ type: 'community-message', message: line(1, 'OD RAZU') }), slept(20)]), true);
      assert.match(next.textContent, /OD RAZU/);
      await stuck;
    } finally {
      g.fetch = real;
      AbortSignal.timeout = timeout;
    }
  });

  it('questions work in a browser that cannot limit their time (iOS 15)', async () => {
    const { api } = await import(String(new URL('api.js', web)));
    const timeout = AbortSignal.timeout;
    (AbortSignal as any).timeout = undefined;
    try {
      assert.equal((await api('GET', '/v1/gifs')).enabled, true);
    } finally {
      AbortSignal.timeout = timeout;
    }
  });

  it('GIFs go through the server until it says they need not, and follow a change in the panel', async () => {
    const { gifCard } = await import(String(new URL('gif.js', web)));
    const real = Date.now;
    let ahead = 0;
    Date.now = () => real() + ahead;
    const shown = async () => {
      gifCard({ v: 1, p: 'giphy', k: 'gif', id: 'kot', t: 'kot', w: 200, h: 100, a: GIF.preview, f: GIF.full });
      await new Promise((r) => setTimeout(r, 5));
      const img = made.findLast((n) => n.attrs.loading === 'lazy')!;
      return ((img as any).src ?? img.attrs.src) as string;
    };
    const through = `/v1/gifs/media?u=${encodeURIComponent(GIF.preview)}`;
    try {
      // asked again after a while: the server does not answer for a moment
      ahead = 6 * 60_000;
      now.gifStatus = 502;
      assert.equal(await shown(), through);
      // switched off in the panel
      ahead += 20_000;
      now.gifStatus = 200;
      now.gifProxy = false;
      assert.equal(await shown(), GIF.preview);
      // and on again
      ahead += 6 * 60_000;
      now.gifProxy = true;
      assert.equal(await shown(), through);
    } finally {
      Date.now = real;
      now.gifStatus = 200;
    }
  });

  it('a storage that fails for a moment does not cost the kept key', async () => {
    now.readFails = 1;
    await e2e.startKeys('me');
    assert.equal(stored.get('chat:me'), phoneKey);
    now.readFails = 2;
    await e2e.startKeys('me');
    assert.equal(stored.get('chat:me'), phoneKey);
  });

  it('a phone removed from the devices can get a new key', async () => {
    now.revoked = true;
    await e2e.startKeys('me');
    assert.equal(e2e.keyRemoved(), true);
    assert.equal(stored.get('chat:me'), phoneKey, 'only when the player asks');
    now.revoked = false;
    await e2e.renewKey();
    assert.equal(e2e.keyRemoved(), false);
    assert.notEqual((stored.get('chat:me') as { device: string }).device, phoneKey.device);
  });
});
