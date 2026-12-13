import assert from 'node:assert/strict';
import type http from 'node:http';
import { describe, it } from 'node:test';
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
});
