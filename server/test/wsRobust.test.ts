import assert from 'node:assert/strict';
import fs, { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../src/app.ts';

// Messages nobody signed in can send must not take the server down for everyone.

const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-ws-robust-'));
let base = '';
let app: ReturnType<typeof createApp>;

before(async () => {
  app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: true, loginsPerMinute: 1000, oauth: {} });
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  // the last socket's close is handled first
  await new Promise((r) => setTimeout(r, 200));
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Opens a socket, sends what is given, and waits until the server closes it (or a moment passes). */
async function send(at: string, data: string) {
  const ws = new WebSocket(base.replace('http', 'ws') + at);
  ws.on('error', () => {});
  await new Promise<void>((r) => ws.once('open', () => r()));
  ws.send(data);
  await new Promise<void>((r) => {
    ws.once('close', () => r());
    setTimeout(() => {
      ws.terminate();
      r();
    }, 500);
  });
}

const healthy = async () => (await fetch(base + '/v1/health')).status === 200;

describe('websockets with bad messages', () => {
  it('null, a number and a list do not end the process', async () => {
    for (const at of ['/v1/ws', '/v1/lan']) for (const bad of ['null', '42', '[]', '"x"']) await send(at, bad);
    assert.ok(await healthy());
  });

  it('a frame over the size limit only closes that connection', async () => {
    await send('/v1/ws', 'x'.repeat(9000));
    assert.ok(await healthy());
  });

  it('an address that is none ("//") is answered, asked for or upgraded to', async () => {
    const raw = (text: string) => new Promise<string>((done) => {
      let got = '';
      const s = net.connect(Number(new URL(base).port), '127.0.0.1', () => s.write(text));
      s.on('data', (d) => (got += d));
      s.on('error', () => {});
      s.on('close', () => done(got));
    });
    for (const at of ['//', '//[', '///', '/%', '//x:99999/']) {
      assert.match(await raw(`GET ${at} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 404/, at);
      await raw(`GET ${at} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
    }
    assert.ok(await healthy());
  });

  it('a database that cannot be written when a player leaves does not end the process', async () => {
    // another program writing is waited for first
    assert.equal((app.db.sql.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout, 5000);
    const { token } = (await (await fetch(base + '/v1/auth/dev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Zajeta' }) })).json()) as { token: string };
    let tried = false;
    app.db.touch = () => {
      tried = true;
      throw new Error('database is locked');
    };
    try {
      await send('/v1/ws', JSON.stringify({ type: 'auth', token }));
      for (let i = 0; i < 100 && !tried; i++) await new Promise((r) => setTimeout(r, 10));
      assert.ok(tried);
      assert.ok(await healthy());
    } finally {
      delete (app.db as { touch?: unknown }).touch;
    }
  });

  it('a download broken off halfway closes its file', async () => {
    const sign = async (name: string) => (await (await fetch(base + '/v1/auth/dev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })).json()) as { token: string; user: { id: string } };
    const [ala, bob] = [await sign('AlaPobiera'), await sign('BobPobiera')];
    app.db.addFriendship(ala.user.id, bob.user.id);
    const auth = { Authorization: `Bearer ${ala.token}` };
    const { id } = (await (await fetch(`${base}/v1/images/${bob.user.id}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(100) })).json()) as { id: string };
    // too big to fit in the sockets' buffers: the server is still reading when the player goes
    fs.writeFileSync(path.join(dir, 'chat-images', `${id}.bin`), Buffer.alloc(30 * 1024 * 1024));
    const opened: fs.ReadStream[] = [];
    const real = fs.createReadStream;
    fs.createReadStream = ((...a: Parameters<typeof real>) => {
      const s = real(...a);
      opened.push(s);
      return s;
    }) as typeof real;
    syncBuiltinESMExports();
    try {
      await new Promise<void>((done) => {
        const req = http.get(`${base}/v1/images/${id}`, { headers: auth }, (res) => res.once('data', () => {
          req.destroy();
          done();
        }));
        req.on('error', () => {});
      });
      for (let i = 0; i < 100 && !opened[0]?.closed; i++) await new Promise((r) => setTimeout(r, 10));
      assert.equal(opened.length, 1);
      assert.ok(opened[0].closed);
    } finally {
      fs.createReadStream = real;
      syncBuiltinESMExports();
    }
  });

  it('a sign-in that does not come in time is not called a bad session (4001 makes the clients forget it)', async () => {
    const ws = new WebSocket(base.replace('http', 'ws') + '/v1/ws');
    assert.equal(await new Promise((r) => ws.once('close', r)), 4000);
  });

  it('a request body over the limit is refused without ending the process', async () => {
    const big = await fetch(base + '/v1/auth/dev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x'.repeat(40_000) }) }).catch(() => undefined);
    if (big) assert.equal(big.status, 413);
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(await healthy());
  });

  it('signs in afterwards as usual', async () => {
    const { token } = (await (await fetch(base + '/v1/auth/dev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ola' }) })).json()) as { token: string };
    const ws = new WebSocket(base.replace('http', 'ws') + '/v1/ws');
    await new Promise<void>((r) => ws.once('open', () => r()));
    ws.send(JSON.stringify({ type: 'auth', token }));
    const ready = await new Promise<{ type: string }>((r) => ws.once('message', (m) => r(JSON.parse(String(m)))));
    assert.equal(ready.type, 'ready');
    ws.close();
  });
});
