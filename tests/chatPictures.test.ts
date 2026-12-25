import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pictureGone, PictureStore } from '../src/renderer/chatPictures';

describe('pictures in the chats', () => {
  it('calls a picture gone only when the server says it has none', () => {
    const ipc = (code: string) => new Error(`Error invoking remote method 'social:image': Error: social:${code}`);
    assert.equal(pictureGone(ipc('not_found')), true);
    assert.equal(pictureGone(ipc('http_404')), true);
    // no connection, too many pictures at once, the server restarting: it may come the next time
    for (const code of ['offline', 'rate_limited', 'http_502', 'unauthorized']) assert.equal(pictureGone(ipc(code)), false, code);
  });

  it('asks for a picture once, keeps the ones shown last, and asks again for one that failed', async () => {
    const store = new PictureStore(2);
    const asked: string[] = [];
    const get = (id: string) => store.get(id, async () => {
      asked.push(id);
      if (id === 'zly' && asked.filter((x) => x === id).length === 1) throw new Error('social:offline');
      return `data:${id}`;
    });
    assert.deepEqual(await Promise.all([get('a'), get('a'), get('b')]), ['data:a', 'data:a', 'data:b']);
    // 'a' is shown again, so 'b' is the one that makes room
    await get('a');
    await get('c');
    assert.deepEqual(['a', 'b', 'c'].map((id) => store.has(id)), [true, false, true]);
    assert.deepEqual(asked, ['a', 'b', 'c']);
    await assert.rejects(get('zly'));
    assert.equal(store.has('zly'), false);
    assert.equal(await get('zly'), 'data:zly');
  });
});
