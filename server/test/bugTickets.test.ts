import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.ts';
import { botKey } from '../src/botLog.ts';

const dir = mkdtempSync(path.join(os.tmpdir(), 'slash-bugtickets-'));
const TOKEN = 'token-bota-do-testow';
let base = '';
let app: ReturnType<typeof createApp>;

async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await fetch(base + url, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => undefined)) as any };
}
const login = async (name: string) => (await call('POST', '/v1/auth/dev', undefined, { name })).body as { token: string; user: { id: string } };
const bot = (method: string, url: string, body?: unknown) => call(method, `/v1/bot/bugs${url}`, botKey(TOKEN), body);
const done = (id: number, body: object = {}) => bot('POST', `/work/${id}`, { ok: true, ...body });
const report = { title: 'Gra się wyłącza', body: 'Po wejściu na serwer gra znika.' };
/** A Discord message's id, each newer than the one before. */
let snowflake = 1_300_000_000_000_000_000n;
const next = () => String(++snowflake);

before(async () => {
  app = createApp({ dbFile: path.join(dir, 'test.db'), publicUrl: 'https://slashclient.pl', allowDevLogin: true, oauth: {}, adminHandles: ['Szef'], webDir: path.join(import.meta.dirname, '../web'), storage: { secretKey: 'a'.repeat(64) } });
  app.settings.set({ 'security.reportsPerMinute': 1000, 'discordRoles.botToken': TOKEN }, 'test');
  await new Promise<void>((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('private bug reports', () => {
  it('are seen only by their author and the team', async () => {
    const [me, other, boss] = [await login('Autor'), await login('Obcy'), await login('Szef')];
    const { bug } = (await call('POST', '/v1/bugs', me.token, report)).body;
    assert.equal(bug.private, true);
    assert.equal(bug.channel, undefined);
    for (const [who, status] of [[undefined, 403], [other.token, 403], [me.token, 200], [boss.token, 200]] as const) {
      assert.equal((await call('GET', `/v1/bugs/${bug.id}`, who)).status, status);
      assert.equal((await call('GET', '/v1/bugs', who)).body.total, status === 200 ? 1 : 0);
    }
    assert.equal((await call('POST', `/v1/bugs/${bug.id}/comments`, other.token, { body: 'hej' })).status, 403);
    assert.equal((await call('PATCH', `/v1/bugs/${bug.id}`, other.token, { status: 'closed' })).status, 403);
    assert.equal((await call('DELETE', `/v1/bugs/${bug.id}`, other.token)).status, 403);
    // support answers too, but does not delete
    assert.equal((await call('POST', `/v1/admin/users/${other.user.id}`, boss.token, { rank: 'support' })).status, 200);
    assert.equal((await call('GET', `/v1/bugs/${bug.id}`, other.token)).body.canSetStatus, true);
    assert.equal((await call('DELETE', `/v1/bugs/${bug.id}`, other.token)).status, 403);
    // past its date it is over, without waiting for anything
    app.db.sql.prepare('UPDATE user_ranks SET expires_at = ? WHERE uuid = ?').run(Date.now() - 1000, other.user.id);
    assert.equal((await call('GET', `/v1/bugs/${bug.id}`, other.token)).status, 403);
    // written before reports were private: as it was
    app.db.sql.prepare('UPDATE bugs SET private = 0 WHERE id = ?').run(bug.id);
    assert.equal((await call('GET', `/v1/bugs/${bug.id}`)).status, 200);
    await call('DELETE', `/v1/bugs/${bug.id}`, boss.token);
  });

  it('take what the launcher sent before the player signed in', async () => {
    const draft = (await call('POST', '/v1/bugs/drafts', undefined, { details: { launcher: '0.9.89', gpu: 'RTX 4070', secret: 'x', mods: ['Sodium 0.6', 5, ''] } })).body.id;
    assert.deepEqual((await call('GET', `/v1/bugs/drafts/${draft}`)).body, { logId: '', details: { launcher: '0.9.89', gpu: 'RTX 4070', mods: ['Sodium 0.6'] } });
    const me = await login('Szkicownik');
    const { bug } = (await call('POST', '/v1/bugs', me.token, { ...report, draft })).body;
    assert.equal(bug.details.gpu, 'RTX 4070');
    assert.equal(bug.version, '0.9.89');
    assert.equal((await call('GET', `/v1/bugs/drafts/${draft}`)).status, 404);
    assert.equal((await call('POST', '/v1/bugs/drafts', undefined, { logId: 'nieistniej' })).body.error, 'bad_log');
    // a big modpack's list fits too
    assert.equal((await call('POST', '/v1/bugs/drafts', undefined, { details: { mods: Array.from({ length: 400 }, (_, i) => `Mod o całkiem długiej nazwie ${i} 1.2.3`) } })).status, 200);
    const second = (await call('POST', '/v1/bugs/drafts', undefined, { details: { cpu: 'Ryzen' } })).body.id;
    assert.deepEqual((await call('POST', '/v1/bugs', me.token, { ...report, draft: second, withDetails: false })).body.bug.details, {});
  });

  it('are limited to a few open ones per player', async () => {
    app.settings.set({ 'bugs.openPerPlayer': 1 }, 'test');
    const me = await login('Gadula');
    const { bug } = (await call('POST', '/v1/bugs', me.token, report)).body;
    assert.equal((await call('POST', '/v1/bugs', me.token, report)).body.error, 'too_many_open');
    // the author closes their own; a closed one takes no more replies from them
    assert.equal((await call('PATCH', `/v1/bugs/${bug.id}`, me.token, { status: 'fixed' })).status, 403);
    assert.equal((await call('PATCH', `/v1/bugs/${bug.id}`, me.token, { status: 'closed' })).status, 200);
    assert.equal((await call('POST', `/v1/bugs/${bug.id}/comments`, me.token, { body: 'jeszcze' })).body.error, 'closed');
    assert.equal((await call('POST', '/v1/bugs', me.token, report)).status, 200);
    app.settings.set({ 'bugs.openPerPlayer': 5 }, 'test');
  });
});

describe('the bot\'s console in the panel', () => {
  it('takes lines from the bot only and shows them to admins only', async () => {
    const [boss, player] = [await login('Szef'), await login('Ciekawski')];
    const send = (token: string, lines: unknown) => call('POST', '/v1/bot/log', token, { lines });
    assert.equal((await send(boss.token, [{ text: 'x' }])).status, 401);
    assert.equal((await send(botKey(TOKEN), 'x')).status, 400);
    assert.equal((await send(botKey(TOKEN), [{ at: Date.now(), text: 'Zalogowano' }, { at: 5, error: true, text: 'Błąd' }, { text: '' }, null])).status, 200);
    assert.equal((await call('GET', '/v1/admin/bot-log', player.token)).status, 403);
    const { body } = await call('GET', '/v1/admin/bot-log', boss.token);
    assert.deepEqual(body.lines.map((l: any) => [l.text, l.error]), [['Zalogowano', 0], ['Błąd', 1]]);
    assert.ok(body.lines[1].at > Date.now() - 60_000, 'a wrong clock is not believed');
    assert.ok(body.seenAt > Date.now() - 60_000);
    assert.deepEqual((await call('GET', `/v1/admin/bot-log?after=${body.lines[0].id}`, boss.token)).body.lines.length, 1);
  });

  it('gives the bot its look and shows how it is doing; a restart is asked for once', async () => {
    const [boss, player] = [await login('Szef'), await login('Ciekawski')];
    const about = '{heart} Bot\n\nDruga linia';
    assert.equal((await call('POST', '/v1/admin/settings', boss.token, { values: { 'bot.status': 'Test', 'bot.presence': 'dnd', 'bot.about': about } })).status, 200);
    const ask = (token: string) => call('POST', '/v1/bot/config', token, { tag: 'Bot#1', servers: 1, members: 7, emojis: ['heart', '<b>'], emojiIds: { heart: '1572813870182174777', bug: '../x' }, startedAt: 5 });
    assert.equal((await ask(boss.token)).status, 401);
    assert.deepEqual((await ask(botKey(TOKEN))).body, { presence: 'dnd', status: 'Test', about, restart: false });
    const { info } = (await call('GET', '/v1/admin/bot-log', boss.token)).body;
    assert.deepEqual([info.tag, info.members, info.emojis, info.emojiIds], ['Bot#1', 7, ['heart'], { heart: '1572813870182174777' }]);
    assert.equal((await call('POST', '/v1/admin/bot/restart', player.token)).status, 403);
    assert.equal((await call('POST', '/v1/admin/bot/restart', boss.token)).status, 200);
    assert.equal((await ask(botKey(TOKEN))).body.restart, true);
    assert.equal((await ask(botKey(TOKEN))).body.restart, false);
  });
});

describe('a report\'s ticket on Discord', () => {
  it('takes a report from the form on Discord, also from someone without an account, who gets it once linked', async () => {
    app.db.sql.exec('DELETE FROM bug_outbox');
    const boss = await login('Szef'), stranger = await login('Obcy');
    const from = '333333333333333333';
    const send = (more = {}) => bot('POST', '', { discordId: from, name: 'gracz z dc', title: 'Gra znika', body: 'Znika po wejściu', version: '0.9.88, 26.3', log: 'https://pastebin.com/abc', ...more });
    assert.equal((await call('POST', '/v1/bot/bugs', boss.token, {})).status, 401);
    assert.equal((await send({ title: ' ' })).status, 400);
    const made = (await send()).body;
    assert.deepEqual([made.linked, made.url], [false, `https://slashclient.pl/zgloszenia/${made.bug}`]);
    // the ticket is opened like any other, with its player in it
    const task = (await bot('GET', '')).body.work[0];
    assert.deepEqual([task.kind, task.author, task.fromDiscord, task.discordIds], ['open', 'gracz z dc', true, [from]]);
    assert.match(task.body, /Log: https:\/\/pastebin\.com\/abc/);
    // private: not for visitors, not for others; the team sees whose it is
    assert.equal((await call('GET', `/v1/bugs/${made.bug}`)).status, 403);
    assert.equal((await call('GET', `/v1/bugs/${made.bug}`, stranger.token)).status, 403);
    assert.ok(!(await call('GET', '/v1/bugs')).body.bugs.some((b: any) => b.id === made.bug));
    assert.equal((await call('GET', `/v1/bugs/${made.bug}`, boss.token)).body.bug.authorName, 'gracz z dc');
    app.settings.set({ 'bugs.openPerPlayer': 1 }, 'test');
    assert.equal((await send()).body.error, 'too_many_open');
    app.settings.set({ 'bugs.openPerPlayer': 5, 'bugs.fromDiscord': false }, 'test');
    assert.equal((await send()).body.error, 'from_discord_off');
    app.settings.set({ 'bugs.fromDiscord': true }, 'test');
    // Discord linked later: the report is theirs
    const me = await login('Zdiscorda');
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('discord', ?, ?)").run(from, me.user.id);
    await bot('GET', '');
    assert.equal((await call('GET', `/v1/bugs/${made.bug}`, me.token)).body.bug.authorHandle, 'Zdiscorda');
    assert.equal((await send()).body.linked, true);
    app.db.sql.exec('DELETE FROM bug_outbox');
  });

  it('keeps the talk of a closed ticket for its player and the team only, for its time', async () => {
    const key = botKey(TOKEN), boss = await login('Szef'), owner = await login('Rozmowca');
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('discord', '444444444444444444', ?)").run(owner.user.id);
    assert.equal((await call('POST', '/v1/bot/transcripts', boss.token, {})).status, 401);
    const made = (await call('POST', '/v1/bot/transcripts', key, { name: 'inne-rozmowca', owner: '444444444444444444' })).body;
    assert.match(made.url, /^https:\/\/slashclient\.pl\/rozmowa\/[\w-]{22}$/);
    assert.equal((await call('POST', `/v1/bot/transcripts/${made.id}`, boss.token, { messages: [] })).status, 401);
    await call('POST', `/v1/bot/transcripts/${made.id}`, key, { messages: [{ at: 1, name: 'Bot', bot: true, body: 'Opisz problem' }, { at: 2, name: 'gracz', author: '444444444444444444', body: 'Hej' }] });
    await call('POST', `/v1/bot/transcripts/${made.id}`, key, { messages: [{ at: 3, name: 'Szef', site: true, body: 'Cześć' }] });
    // the address alone opens nothing
    const stranger = await login('Podgladacz');
    assert.equal((await call('GET', `/v1/transcripts/${made.id}`)).status, 401);
    assert.equal((await call('GET', `/v1/transcripts/${made.id}`, stranger.token)).status, 403);
    assert.equal((await call('GET', `/v1/transcripts/${made.id}`, boss.token)).status, 200);
    const talk = (await call('GET', `/v1/transcripts/${made.id}`, owner.token)).body;
    assert.deepEqual(talk.messages.map((m: any) => [m.name, m.bot, m.staff, m.body]), [['Bot', true, false, 'Opisz problem'], ['gracz', false, false, 'Hej'], ['Szef', false, true, 'Cześć']]);
    assert.ok(!JSON.stringify(talk).includes('444444444444444444'), 'no Discord ids on the page');
    assert.equal(made.linked, true);
    // another badge picked to show, or none: still the team
    app.ranks.store.grant(stranger.user.id, 'support', '', null);
    app.ranks.store.setChoice(stranger.user.id, 'none');
    assert.equal((await call('GET', `/v1/transcripts/${made.id}`, stranger.token)).status, 200);
    app.ranks.store.revoke(stranger.user.id, 'support');
    // someone without an account sees it once that Discord is linked
    const later = (await call('POST', '/v1/bot/transcripts', key, { name: 'inne-pozniej', owner: '555555555555555555' })).body;
    assert.equal(later.linked, false);
    assert.equal((await call('GET', `/v1/transcripts/${later.id}`, stranger.token)).status, 403);
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('discord', '555555555555555555', ?)").run(stranger.user.id);
    assert.equal((await call('GET', `/v1/transcripts/${later.id}`, stranger.token)).status, 200);
    // never opened since: the bot's next question makes it theirs, so it goes with the account
    const unseen = (await call('POST', '/v1/bot/transcripts', key, { name: 'inne-nieotwarta', owner: '666666666666666666' })).body;
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('discord', '666666666666666666', ?)").run(stranger.user.id);
    await bot('GET', '?wait=0');
    assert.equal((app.db.sql.prepare('SELECT owner FROM ticket_transcripts WHERE id = ?').get(unseen.id) as { owner: string }).owner, stranger.user.id);
    // and a name from Discord written before the account was linked is cleared with it
    const old = Number(app.db.sql.prepare("INSERT INTO bugs (author, title, body, status, created_at, updated_at) VALUES (?, 'x', 'x', 'open', 1, 1)").run(stranger.user.id).lastInsertRowid);
    for (const [name, staff] of [['NazwaZDiscorda', 0], ['Pomocnik', 1]] as const) app.db.sql.prepare("INSERT INTO bug_comments (bug_id, author, body, created_at, name, staff) VALUES (?, '', 'x', 1, ?, ?)").run(old, name, staff);
    assert.equal((await call('DELETE', `/v1/admin/users/${stranger.user.id}`, boss.token)).status, 200);
    assert.deepEqual(app.db.sql.prepare('SELECT name FROM bug_comments WHERE bug_id = ? ORDER BY id').all(old).map((c) => c.name), ['', 'Pomocnik']);
    assert.equal(app.db.sql.prepare('SELECT 1 FROM ticket_transcripts WHERE id = ?').get(unseen.id), undefined);
    app.db.sql.prepare('DELETE FROM bugs WHERE id = ?').run(old);
    const page = await fetch(`${base}/rozmowa/${made.id}`);
    assert.match(await page.text(), /noindex[^]*transcript\.js/);
    // a report: the report itself, nothing copied
    const { bug } = (await call('POST', '/v1/bugs', owner.token, report)).body;
    assert.deepEqual((await call('POST', '/v1/bot/transcripts', key, { name: 'zgloszenie', bug: bug.id })).body, { url: `https://slashclient.pl/zgloszenia/${bug.id}`, linked: true });
    // its time is up
    app.db.sql.prepare('UPDATE ticket_transcripts SET created_at = ? WHERE id = ?').run(Date.now() - 31 * 86_400_000, made.id);
    assert.equal((await call('GET', `/v1/transcripts/${made.id}`, owner.token)).status, 404);
    await call('DELETE', `/v1/bugs/${bug.id}`, owner.token);
    app.db.sql.exec("DELETE FROM identities WHERE subject IN ('444444444444444444', '555555555555555555')");
    app.db.sql.exec('DELETE FROM bug_outbox');
  });

  it('lets only the bot in', async () => {
    const boss = await login('Szef');
    assert.equal((await call('GET', '/v1/bot/bugs', boss.token)).status, 401);
    assert.equal((await call('GET', '/v1/bot/bugs')).status, 401);
    app.settings.set({ 'bugs.tickets': false }, 'test');
    assert.equal((await bot('GET', '')).body.error, 'tickets_off');
    app.settings.set({ 'bugs.tickets': true }, 'test');
  });

  it('is opened, talked in from both sides and closed', async () => {
    app.db.sql.exec('DELETE FROM bug_outbox');
    const me = await login('Rozmowca');
    const boss = await login('Szef');
    const { bug } = (await call('POST', '/v1/bugs', me.token, report)).body;
    await call('POST', `/v1/bugs/${bug.id}/comments`, me.token, { body: 'Dopisek przed ticketem' });
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('minecraft', '5018a794ee17437ea5da36e64bd1e59c', ?)").run(me.user.id);
    let { work } = (await bot('GET', '')).body;
    assert.equal(work.length, 1, 'the reply waits for its ticket');
    assert.equal(work[0].kind, 'open');
    assert.equal(work[0].title, report.title);
    assert.equal(work[0].url, `https://slashclient.pl/zgloszenia/${bug.id}`);
    // the category is full: tried again later, nothing lost
    await bot('POST', `/work/${work[0].id}`, { ok: false, error: 'pełna kategoria' });
    assert.deepEqual((await bot('GET', '')).body.work, []);
    app.db.sql.exec('UPDATE bug_outbox SET next_at = 0');
    const channel = next();
    await done(work[0].id, { channel });
    ({ work } = (await bot('GET', '')).body);
    assert.equal(work[0].body, 'Dopisek przed ticketem');
    assert.equal(work[0].avatar, 'https://slashclient.pl/v1/head/5018a794ee17437ea5da36e64bd1e59c', 'a whole address, for Discord');
    assert.equal(work[0].channel, channel);
    await done(work[0].id, { message: next() });

    // linked later: the bot is told whom to let in
    assert.deepEqual((await bot('GET', '')).body.open.find((t: any) => t.bug === bug.id).discordIds, []);
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('discord', '111111111111111111', ?)").run(me.user.id);
    assert.deepEqual((await bot('GET', '')).body.open.find((t: any) => t.bug === bug.id).discordIds, ['111111111111111111']);

    // from Discord: once, even when sent twice, and known by the linked account or by name
    const fromTeam = { message: next(), discordId: '222222222222222222', name: 'Pomocnik', staff: true, body: 'Sprawdzamy' };
    await bot('POST', `/${bug.id}/comments`, fromTeam);
    await bot('POST', `/${bug.id}/comments`, fromTeam);
    await bot('POST', `/${bug.id}/comments`, { message: next(), discordId: '111111111111111111', name: 'x', staff: false, body: 'Dzięki' });
    let page = (await call('GET', `/v1/bugs/${bug.id}`, me.token)).body;
    assert.deepEqual(page.comments.map((c: any) => [c.body, c.staff, c.authorHandle, c.name]), [
      ['Dopisek przed ticketem', false, 'Rozmowca', ''], ['Sprawdzamy', true, null, 'Pomocnik'], ['Dzięki', false, 'Rozmowca', 'x']]);
    assert.deepEqual((await bot('GET', '')).body.work, [], 'what came from Discord does not go back');
    // a reply deleted here goes there too
    await call('DELETE', `/v1/bugs/${bug.id}/comments/${page.comments[2].id}`, me.token);
    ({ work } = (await bot('GET', '')).body);
    assert.equal(work[0].kind, 'delete');
    await done(work[0].id);

    // closed on the site, opened again on Discord (which is not told back what it did itself)
    await call('PATCH', `/v1/bugs/${bug.id}`, boss.token, { status: 'fixed' });
    ({ work } = (await bot('GET', '')).body);
    assert.deepEqual([work[0].kind, work[0].closed, work[0].status], ['status', true, 'fixed']);
    await done(work[0].id);
    await bot('POST', `/${bug.id}/status`, { closed: false });
    page = (await call('GET', `/v1/bugs/${bug.id}`, me.token)).body;
    assert.equal(page.bug.status, 'open');
    await bot('POST', `/${bug.id}/status`, { closed: true });
    assert.equal((await call('GET', `/v1/bugs/${bug.id}`, me.token)).body.bug.status, 'closed');
    assert.deepEqual((await bot('GET', '')).body, { work: [], open: [] });
  });

  it('a deleted account leaves no nick from Discord under its replies', async () => {
    const [me, boss] = [await login('Znikajacy'), await login('Szef')];
    app.db.sql.prepare("INSERT INTO identities (provider, subject, uuid) VALUES ('discord', '666666666666666666', ?)").run(me.user.id);
    const { bug } = (await call('POST', '/v1/bugs', me.token, report)).body;
    await done((await bot('GET', '')).body.work[0].id, { channel: next() });
    await bot('POST', `/${bug.id}/comments`, { message: next(), discordId: '666666666666666666', name: 'nick z dc', staff: false, body: 'Dzięki' });
    await bot('POST', `/${bug.id}/comments`, { message: next(), discordId: '777777777777777777', name: 'Pomocnik', staff: true, body: 'Sprawdzamy' });
    assert.equal((await call('DELETE', `/v1/admin/users/${me.user.id}`, boss.token)).status, 200);
    const { comments } = (await call('GET', `/v1/bugs/${bug.id}`, boss.token)).body;
    assert.deepEqual(comments.map((c: any) => [c.body, c.authorHandle, c.name]), [['Dzięki', null, ''], ['Sprawdzamy', null, 'Pomocnik']]);
    await call('DELETE', `/v1/bugs/${bug.id}`, boss.token);
    app.db.sql.exec('DELETE FROM bug_outbox');
  });

  it('wakes the waiting bot, forgets a closed report\'s ticket and one deleted on Discord', async () => {
    app.db.sql.exec('DELETE FROM bug_outbox');
    const me = await login('Czekacz');
    const waiting = bot('GET', '?wait=20');
    await new Promise((r) => setTimeout(r, 200));
    const started = Date.now();
    const { bug } = (await call('POST', '/v1/bugs', me.token, report)).body;
    const { work } = (await waiting).body;
    assert.ok(Date.now() - started < 5000);
    assert.equal(work[0].bug, bug.id);
    // asked again and again over one connection: nothing stays behind on it
    const sockets = new Set<import('node:net').Socket>();
    const note = (req: import('node:http').IncomingMessage) => sockets.add(req.socket);
    app.server.on('request', note);
    await done(work[0].id, { channel: next() });
    for (let i = 0; i < 4; i++) await bot('GET', '?wait=0.05');
    app.server.off('request', note);
    const before = [...sockets].map((s) => s.listenerCount('close'));
    for (let i = 0; i < 4; i++) await bot('GET', '?wait=0.05');
    assert.deepEqual([...sockets].map((s) => s.listenerCount('close')), before);
    app.db.sql.prepare("UPDATE bugs SET channel = '' WHERE id = ?").run(bug.id);
    await call('PATCH', `/v1/bugs/${bug.id}`, me.token, { status: 'closed' });
    assert.deepEqual((await bot('GET', '')).body.work, [], 'closed before it had a ticket');
    // opened again: now it needs one
    const boss = await login('Szef');
    await call('PATCH', `/v1/bugs/${bug.id}`, boss.token, { status: 'open' });
    const [again] = (await bot('GET', '')).body.work;
    assert.deepEqual([again.kind, again.bug], ['open', bug.id]);
    await call('PATCH', `/v1/bugs/${bug.id}`, boss.token, { status: 'closed' });
    assert.deepEqual((await bot('GET', '')).body.work, []);

    const other = (await call('POST', '/v1/bugs', me.token, report)).body.bug;
    await done((await bot('GET', '')).body.work[0].id, { channel: next() });
    await call('POST', `/v1/bugs/${other.id}/comments`, me.token, { body: 'jest tam kto?' });
    await bot('POST', `/work/${(await bot('GET', '')).body.work[0].id}`, { gone: true });
    assert.deepEqual((await bot('GET', '')).body, { work: [], open: [] });
    assert.equal((await call('GET', `/v1/bugs/${other.id}`, me.token)).body.ticket.state, '');
  });
});

describe('stopping the server', () => {
  it('does not wait for a bot that asks again as soon as it is answered', async () => {
    const own = createApp({ dbFile: path.join(dir, 'stop.db'), publicUrl: 'https://slashclient.pl', allowDevLogin: true, oauth: {}, storage: { secretKey: 'a'.repeat(64) } });
    own.settings.set({ 'discordRoles.botToken': TOKEN }, 'test');
    await new Promise<void>((r) => own.server.listen(0, r));
    const url = `http://127.0.0.1:${(own.server.address() as AddressInfo).port}/v1/bot/bugs?wait=25`;
    const polling = (async () => {
      while (true) if (!(await fetch(url, { headers: { Authorization: `Bearer ${botKey(TOKEN)}` } }).then((r) => r.text(), () => undefined))) return;
    })();
    await new Promise((r) => setTimeout(r, 300));
    const started = Date.now();
    await own.close();
    assert.ok(Date.now() - started < 8000, `${Date.now() - started} ms`);
    await polling;
  });
});
