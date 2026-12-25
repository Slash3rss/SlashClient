import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import { describe, it } from 'node:test';
import { redactLog, sendBugDraft, shareLog } from '../src/main/logshare';

describe('sharing logs', () => {
  it('leaves a bug report\'s details on the server, and goes on without them on an older one', async () => {
    let received: unknown;
    let status = 200;
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received = JSON.parse(body);
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status === 200 ? { id: 'szkic' } : { error: 'not_found' }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/`;
    assert.equal(await sendBugDraft(base, 'AbCdE12345', { gpu: 'RTX' }), 'szkic');
    assert.deepEqual(received, { logId: 'AbCdE12345', details: { gpu: 'RTX' } });
    status = 404;
    assert.equal(await sendBugDraft(base, '', {}), '');
    server.close();
    assert.equal(await sendBugDraft(base, '', {}), '');
  });

  it('hides the home folder and tokens', () => {
    const text = `> ${os.homedir()}/Library/Application Support/SlashClient/runtimes/java --accessToken abc.def.ghi\nSetting user: Steve`;
    const out = redactLog(text);
    assert.ok(!out.includes(os.homedir()));
    assert.match(out, /~\/Library\/Application Support/);
    assert.match(out, /--accessToken \[ukryte\]/);
    assert.match(out, /Setting user: Steve/);
  });

  it('hides the home folder however the log writes it, and leaves other text alone', () => {
    const win = 'C:\\Users\\Jan Żak';
    for (const [line, clean] of [
      ['> C:\\Users\\Jan Żak\\AppData\\x.exe', '> ~\\AppData\\x.exe'],
      ['Source=file:/C:/Users/Jan%20Żak/AppData/x.jar', 'Source=file:/~/AppData/x.jar'],
      ['jar:file:///c:/users/JAN%20%C5%BBak/x.jar', 'jar:file:///~/x.jar'],
      ['uri=file%3A%2F%2FC%3A%2FUsers%2FJan%20%c5%bbak%2Fx', 'uri=file%3A%2F%2F~%2Fx'],
      ['{"path":"C:\\\\Users\\\\Jan Żak\\\\mods"}', '{"path":"~\\\\mods"}'],
      ['home is "C:/Users/Jan Żak".', 'home is "~".'],
      ['C:\\Users\\Jan Żakowski\\x C:\\Users\\Public\\y Jan Żak joined', 'C:\\Users\\Jan Żakowski\\x C:\\Users\\Public\\y Jan Żak joined'],
    ]) assert.equal(redactLog(line, win), clean);
    assert.equal(redactLog('file:/Users/ala/Library/x /users/ala/y /Users/ala2/z', '/Users/ala'), 'file:~/Library/x ~/y /Users/ala2/z');
    assert.equal(redactLog('/home/jan.k/mods /home/janek /home/jan.k.old', '/home/jan.k'), '~/mods /home/janek /home/jan.k.old');
    assert.equal(redactLog('/root/.slashclient /data/root/x textures/root', '/root'), '~/.slashclient /data/root/x textures/root');
    assert.equal(redactLog('a/b', '/'), 'a/b');
  });

  it('posts the redacted log and returns the link', async () => {
    let received = '';
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received = req.url === '/v1/logs' ? body : '';
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ id: 'AbCdE12345', url: '/logi/AbCdE12345' }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
    const shared = await shareLog(`${os.homedir()}/x
line`, `${base}/`);
    server.close();
    assert.deepEqual(shared, { url: `${base}/logi/AbCdE12345`, id: 'AbCdE12345' });
    assert.equal(received, '~/x\nline');
  });
});
