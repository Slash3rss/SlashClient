import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { uploadSlots } from '../src/uploadSlots.ts';

describe('uploads read at once per account', () => {
  it('turns away a third upload before reading it, and frees the slot when one ends', async () => {
    const fail = (status: number, code: string): never => {
      throw Object.assign(new Error(code), { status });
    };
    const slot = uploadSlots(2, fail);
    let resumed = 0;
    const req = { resume: () => resumed++ } as unknown as http.IncomingMessage;
    let finish!: () => void;
    const open = new Promise<void>((r) => (finish = r));
    const reading = [slot('a', req, () => open), slot('a', req, () => open)];
    await assert.rejects(slot('a', req, async () => 'x'), /rate_limited/);
    assert.equal(resumed, 1);
    // another account is not held up
    assert.equal(await slot('b', req, async () => 'b'), 'b');
    // a failed read lets its slot go too
    finish();
    await Promise.all(reading);
    await assert.rejects(slot('a', req, async () => fail(413, 'too_large')), /too_large/);
    assert.equal(await slot('a', req, async () => 'ok'), 'ok');
  });

  it('counts every kind of upload of an account together on the server', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-slots-'));
    const app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'http://localhost', allowDevLogin: true, oauth: {} });
    await new Promise<void>((r) => app.server.listen(0, r));
    const port = (app.server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/v1/auth/dev`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Uploader' }) });
    const { token } = (await res.json()) as { token: string };
    // an upload whose body has not all come yet holds its slot
    const started: http.ClientRequest[] = [];
    const send = (method: string, url: string) => new Promise<number>((resolve) => {
      const req = http.request({ port, method, path: url, headers: { Authorization: `Bearer ${token}`, 'Content-Length': 100_000 } }, (r) => {
        r.resume();
        resolve(r.statusCode ?? 0);
      });
      req.on('error', () => resolve(0));
      // a read that went on (no slot check) would wait for the rest forever
      setTimeout(() => resolve(-1), 3000).unref();
      req.write(Buffer.alloc(10));
      started.push(req);
    });
    void send('POST', '/v1/media');
    void send('PUT', '/v1/cloud-profiles/profile-one');
    await new Promise((r) => setTimeout(r, 200));
    // a screenshot next to a screenshot and a cloud profile: the third one is turned away
    const third = await send('POST', '/v1/media');
    assert.equal(third, 429);
    for (const req of started) req.destroy();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
