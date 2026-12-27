import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { backupDevice, openBackup, passwordProblem, PasswordTries, sealBackup, SCRYPT } from '../src/main/chatBackup';
import { ChatKeys } from '../src/main/chatKeys';
import { decrypt, encrypt, envelopeDevices, fingerprint, messageKey, newDeviceKey, openWithKey, rewrap } from '../src/main/chatCrypto';

const CHEAP = { N: 2 ** 14, r: 8, p: 1 };

describe('chat history hand-over (re-wrapping)', () => {
  const pc = newDeviceKey();
  const laptop = newDeviceKey();
  const bob = newDeviceKey();
  const eve = newDeviceKey();
  const text = encrypt('stara wiadomość', bob, [bob, pc].map((k) => ({ device: k.device, pub: k.publicKey })), 'bob|ala');

  it('lets a device that reads a message hand its key to a new one', () => {
    assert.deepEqual(envelopeDevices(text).sort(), [bob.device, pc.device].sort());
    assert.equal(decrypt(text, laptop, 'bob|ala'), undefined);
    const key = messageKey(text, pc, 'bob|ala')!;
    assert.equal(key.length, 32);
    const extra = rewrap(key, pc, { device: laptop.device, pub: laptop.publicKey }, 'bob|ala');
    assert.equal(extra.by, pc.device);
    // the wrap holds no key in the clear
    assert.ok(!JSON.stringify(extra).includes(key.toString('base64')));
    assert.equal(decrypt(text, laptop, 'bob|ala', extra), 'stara wiadomość');
    assert.equal(openWithKey(text, messageKey(text, laptop, 'bob|ala', extra)!, 'bob|ala'), 'stara wiadomość');
    // not for another device, nor for another conversation
    assert.equal(decrypt(text, eve, 'bob|ala', extra), undefined);
    assert.equal(decrypt(text, laptop, 'eve|ala', extra), undefined);
    // a wrap from someone else's key (a server slipping one in) does not open the real message
    const fake = rewrap(Buffer.alloc(32, 7), eve, { device: laptop.device, pub: laptop.publicKey }, 'bob|ala');
    assert.equal(decrypt(text, laptop, 'bob|ala', fake), undefined);
    // a changed wrap does not open
    assert.equal(decrypt(text, laptop, 'bob|ala', { ...extra, ct: Buffer.alloc(48, 1).toString('base64') }), undefined);
  });

  it('shows the same short fingerprint for the same key on both devices', () => {
    assert.match(fingerprint(laptop.publicKey), /^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);
    assert.equal(fingerprint(laptop.publicKey), fingerprint(laptop.publicKey));
    assert.notEqual(fingerprint(laptop.publicKey), fingerprint(pc.publicKey));
  });
});

describe('chat key backup with a password', () => {
  const backup = newDeviceKey();

  it('seals the key with scrypt and opens it only with the password and the same account', async () => {
    const blob = await sealBackup(backup, 'Zielony-Creeper-42', 'ala', CHEAP);
    const b = JSON.parse(blob);
    // what the server keeps: the KDF and its parameters, a random salt, the sealed key; never the password or the key
    assert.deepEqual([b.v, b.kdf, b.N, b.r, b.p, b.device], [1, 'scrypt', CHEAP.N, CHEAP.r, CHEAP.p, backup.device]);
    assert.equal(Buffer.from(b.salt, 'base64').length, 16);
    assert.ok(!blob.includes('Zielony') && !blob.includes(backup.privateKey));
    assert.equal(backupDevice(blob), backup.device);
    assert.notEqual(JSON.parse(await sealBackup(backup, 'Zielony-Creeper-42', 'ala', CHEAP)).salt, b.salt);

    assert.deepEqual(await openBackup(blob, 'Zielony-Creeper-42', 'ala'), backup);
    await assert.rejects(openBackup(blob, 'zielony-creeper-42', 'ala'), /wrong_password/);
    await assert.rejects(openBackup(blob, 'Zielony-Creeper-42', 'ola'), /wrong_password/);
    // parameters a server could set to hang the launcher are refused before any work
    await assert.rejects(openBackup(JSON.stringify({ ...b, N: 2 ** 24 }), 'Zielony-Creeper-42', 'ala'), /bad_backup/);
    await assert.rejects(openBackup('{', 'x', 'ala'), /bad_backup/);
    // the same letters typed another way (NFC/NFD) are the same password
    const pl = await sealBackup(backup, 'Zażółć-gęślą-1', 'ala', CHEAP);
    assert.deepEqual(await openBackup(pl, 'Zażółć-gęślą-1'.normalize('NFD'), 'ala'), backup);
  });

  it('opens what was sent to the backup key, as any device would', async () => {
    const opened = await openBackup(await sealBackup(backup, 'Zielony-Creeper-42', 'ala', CHEAP), 'Zielony-Creeper-42', 'ala');
    const bob = newDeviceKey();
    const text = encrypt('po kopii', bob, [{ device: backup.device, pub: backup.publicKey }], 'bob|ala');
    assert.equal(decrypt(text, opened, 'bob|ala'), 'po kopii');
  });

  it('uses a strong KDF by default', () => {
    assert.ok(SCRYPT.N >= 2 ** 17 && SCRYPT.r >= 8);
  });

  it('wants a password that is not weak', () => {
    assert.equal(passwordProblem('krótkie1'), 'too_short');
    assert.equal(passwordProblem('aaaaaaaaaaaaaaaa'), 'too_simple');
    assert.equal(passwordProblem('abcdefghij'), 'too_simple');
    assert.equal(passwordProblem('1234567890'), 'too_common');
    assert.equal(passwordProblem('Minecraft123'), 'too_common');
    assert.equal(passwordProblem('Zielony-Creeper-42'), undefined);
    // a long passphrase of words is fine without digits
    assert.equal(passwordProblem('zielony creeper skacze wysoko'), undefined);
    assert.equal(passwordProblem('x'.repeat(300)), 'too_long');
  });

  it('slows down wrong passwords typed in a row', () => {
    let now = 0;
    const tries = new PasswordTries(() => now);
    for (let i = 0; i < 4; i++) tries.failed();
    assert.equal(tries.wait(), 0);
    tries.failed();
    assert.equal(tries.wait(), 15_000);
    now += 15_000;
    assert.equal(tries.wait(), 0);
    tries.failed();
    assert.equal(tries.wait(), 30_000);
    tries.succeeded();
    assert.equal(tries.wait(), 0);
  });
});

describe('the backup and a change of account', () => {
  it('sends nothing when another account was picked while the key was being sealed', async () => {
    const posts: string[] = [];
    const key = newDeviceKey();
    let me = 'ala';
    const blob = await sealBackup(key, 'Zielony-Creeper-42', 'ala', CHEAP);
    const keys = new ChatKeys({
      call: async (method, url) => {
        if (method === 'POST') posts.push(url);
        return { devices: [], backup: { device: key.device, pub: key.publicKey, blob }, limits: { wrapsPerRequest: 60, historyPerRequest: 200, handoverDays: 30 }, wraps: [], next: null } as any;
      },
      own: () => key, me: () => me, shares: () => [], saveShares: () => {}, emit: () => {}, senders: async () => new Set(), scrypt: CHEAP,
    });
    await keys.refresh();
    for (const act of [() => keys.setBackup('Zielony-Creeper-43'), () => keys.changeBackupPassword('Zielony-Creeper-42', 'Zielony-Creeper-43')]) {
      me = 'ala';
      posts.length = 0;
      const going = act();
      me = 'ola';
      await assert.rejects(going, /other_account/);
      assert.deepEqual(posts, []);
    }
  });
});

describe('a long hand-over, or one that broke off', () => {
  const [ala, phone] = [newDeviceKey(), newDeviceKey()];
  const page = (id: number, next: string | null) => ({ items: [{ kind: 'm', id, from: 'ala', to: 'bob', text: encrypt('hej', ala, [{ device: ala.device, pub: ala.publicKey }], 'ala|bob') }], next });

  /** A launcher whose server says "too many requests" `refusals` times while the history goes over. */
  function launcher(share: object, refusals = 0) {
    let shares: any[] = [{ account: 'ala', cursor: 'm0', done: 0, ...share }];
    const seen = { wrapped: [] as number[], pages: [] as string[], done: 0, pauses: 0 };
    const now = { me: 'ala', onWrap: () => {} };
    const keys = new ChatKeys({
      call: async (method, url, body) => {
        if (url === '/v1/chat-keys') return { devices: [], backup: null, limits: { wrapsPerRequest: 60, historyPerRequest: 200, handoverDays: 30 } } as any;
        if (url.startsWith('/v1/chat-keys/history')) {
          const after = /after=(\w+)/.exec(url)![1];
          seen.pages.push(after);
          return page(after === 'm0' ? 1 : 2, after === 'm0' ? 'm1' : null) as any;
        }
        if (method === 'POST' && url === '/v1/chat-keys/wraps') {
          const id = (body as any).wraps[0].id;
          if (id === 2 && refusals-- > 0) throw Object.assign(new Error('rate_limited'), { httpStatus: 429 });
          seen.wrapped.push(id);
          now.onWrap();
        }
        if (method === 'POST' && (body as any).handover === 'done') seen.done++;
        return { wraps: [], next: null } as any;
      },
      own: () => ala, me: () => now.me, shares: () => shares, saveShares: (list) => { shares = list; }, emit: () => {},
      senders: async () => new Set([ala.publicKey]), pause: async () => void seen.pauses++,
    });
    return Object.assign(now, { keys, seen, shares: () => shares });
  }

  it('waits when the server has had enough for this minute, and goes on from the same page', async () => {
    const { keys, seen, shares } = launcher({ device: phone.device, pub: phone.publicKey }, 2);
    await keys.refresh();
    await keys.idle();
    assert.deepEqual(seen, { wrapped: [1, 2], pages: ['m0', 'm1', 'm1', 'm1'], done: 1, pauses: 2 });
    assert.deepEqual(shares(), []);
  });

  it('stops when another account is chosen, and goes on from there when this one is back', async () => {
    const server = launcher({ device: phone.device, pub: phone.publicKey });
    server.onWrap = () => { server.me = 'ola'; };
    await server.keys.refresh();
    await server.keys.idle();
    assert.deepEqual(server.seen, { wrapped: [1], pages: ['m0'], done: 0, pauses: 0 });
    assert.equal(server.shares().length, 1);
    server.onWrap = () => {};
    server.me = 'ala';
    await server.keys.refresh();
    await server.keys.idle();
    assert.equal(server.seen.wrapped.at(-1), 2);
    assert.equal(server.seen.done, 1);
    assert.deepEqual(server.shares(), []);
  });

  it('does not call the history read when the launcher was started again before the chat password opened it all', async () => {
    const { keys, seen, shares } = launcher({ device: ala.device, pub: ala.publicKey, own: true, cursor: 'm1' });
    await keys.refresh();
    await keys.idle();
    assert.deepEqual(seen, { wrapped: [], pages: [], done: 0, pauses: 0 });
    assert.deepEqual(shares(), []);
  });

  it('fetches only the wraps made elsewhere for a key it has', async () => {
    const { keys, shares } = launcher({ device: phone.device, pub: phone.publicKey });
    assert.equal(keys.wants(ala.device), true);
    // the phone's, which this launcher is making itself just now
    assert.equal(keys.wants(phone.device), false);
    shares().push({ account: 'ala', device: ala.device });
    assert.equal(keys.wants(ala.device), false);
  });
});

describe('who sent an encrypted message', () => {
  it('shows a message as the friend\'s only when it was sealed by a key of one of their devices', () => {
    const ala = newDeviceKey();
    const bob = newDeviceKey();
    const eve = newDeviceKey();
    const keys = new ChatKeys({
      call: async () => { throw new Error('offline'); }, own: () => ala, me: () => 'ala', shares: () => [], saveShares: () => {}, emit: () => {},
      senders: async () => new Set(),
    });
    const forAla = [{ device: ala.device, pub: ala.publicKey }];
    const bobs = new Set([bob.publicKey]);
    assert.deepEqual(keys.openVerified(encrypt('hej', bob, forAla, 'bob|ala'), 'bob|ala', 'bob', bobs), { text: 'hej', verified: true });
    // someone else's key (a server slipping a message in): it opens, but is not Bob's
    assert.deepEqual(keys.openVerified(encrypt('przelej mi diamenty', eve, forAla, 'bob|ala'), 'bob|ala', 'bob', bobs), { text: 'przelej mi diamenty', verified: false });
    // Bob's keys unknown (not fetched): not shown as his either
    assert.equal(keys.openVerified(encrypt('hej', bob, forAla, 'bob|ala'), 'bob|ala', 'bob', new Set())?.verified, false);
    // the player's own message, sealed by this launcher
    assert.equal(keys.openVerified(encrypt('moja', ala, forAla, 'ala|bob'), 'ala|bob', 'ala', new Set())?.verified, true);
    // not for this launcher: nothing
    assert.equal(keys.openVerified(encrypt('hej', bob, [{ device: eve.device, pub: eve.publicKey }], 'bob|ala'), 'bob|ala', 'bob', bobs), undefined);
  });

  it('does not hand a group message over as someone\'s when its key is not theirs', async () => {
    const [ala, bob, eve, phone] = [newDeviceKey(), newDeviceKey(), newDeviceKey(), newDeviceKey()];
    const forAla = [{ device: ala.device, pub: ala.publicKey }];
    const aad = 'group:g1|bob';
    const items = [bob, eve].map((k, i) => ({ kind: 'g', id: i + 1, from: 'bob', group: 'g1', text: encrypt('hej', k, forAla, aad) }));
    const handed = async (groupSenders?: () => Promise<ReadonlySet<string> | undefined>) => {
      let shares: any[] = [{ account: 'ala', device: phone.device, pub: phone.publicKey, cursor: 'm0', done: 0 }];
      const ids: number[] = [];
      const keys = new ChatKeys({
        call: async (method, url, body) => {
          if (url === '/v1/chat-keys') return { devices: [], backup: null, limits: { wrapsPerRequest: 200, historyPerRequest: 200, handoverDays: 30 } } as any;
          if (url.startsWith('/v1/chat-keys/history')) return { items, next: null } as any;
          if (method === 'POST' && url === '/v1/chat-keys/wraps') ids.push(...(body as any).wraps.map((w: any) => w.id));
          return { wraps: [], next: null } as any;
        },
        own: () => ala, me: () => 'ala', shares: () => shares, saveShares: (list) => { shares = list; }, emit: () => {}, senders: async () => new Set(), groupSenders,
      });
      await keys.refresh();
      await keys.resume();
      return ids;
    };
    assert.deepEqual(await handed(async () => new Set([bob.publicKey])), [1]);
    // an older server cannot tell: as before
    assert.deepEqual(await handed(async () => undefined), [1, 2]);
  });

  it('still shows the player\'s own messages from a device removed since as theirs', async () => {
    const ala = newDeviceKey();
    const oldPc = newDeviceKey();
    const state = { devices: [], backup: null, limits: { wrapsPerRequest: 200, historyPerRequest: 200, handoverDays: 30 }, past: [oldPc.publicKey] };
    const keys = new ChatKeys({
      call: async (_m, url) => (url === '/v1/chat-keys' ? state : { wraps: [], next: null }) as any,
      own: () => ala, me: () => 'ala', shares: () => [], saveShares: () => {}, emit: () => {}, senders: async () => new Set(),
    });
    const sent = encrypt('z laptopa', oldPc, [{ device: ala.device, pub: ala.publicKey }], 'ala|bob');
    assert.equal(keys.openVerified(sent, 'ala|bob', 'ala', new Set())?.verified, false);
    await keys.refresh();
    assert.equal(keys.openVerified(sent, 'ala|bob', 'ala', new Set())?.verified, true);
    // a past key of the player's says nothing about a friend's message
    assert.equal(keys.openVerified(encrypt('hej', oldPc, [{ device: ala.device, pub: ala.publicKey }], 'bob|ala'), 'bob|ala', 'bob', new Set())?.verified, false);
  });
});
