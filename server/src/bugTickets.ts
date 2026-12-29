import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Bug, Db } from './db.ts';
import type { SettingDef, Settings } from './settings.ts';

/**
 * A bug report's ticket on Discord. The Discord bot is a program of its own (SlashClient-discord): it asks
 * here what to do (GET /v1/bot/bugs, held open until there is something) and says how it went. What waits is
 * kept in the database, so a bot that is off, or a full ticket category, only delays a ticket; the report
 * itself is always on the site.
 *
 * - from the site: a new report opens a ticket, a reply is posted in it, closing or reopening follows.
 * - from Discord: messages in the ticket become replies here (`last` = the newest one taken, so the bot can
 *   send what it missed), and the ticket's own close button closes the report.
 * - a report written in the bot's own form on Discord (POST /v1/bot/bugs) is a report like any other: it is on
 *   the site, and its ticket is opened the same way. Its player may have no account here: then the author is
 *   `discord:<id>`, and the report becomes theirs once they link that Discord.
 * - `open` lists the tickets with their players' Discord accounts, so someone who joins the Discord server
 *   or links Discord later is still let in.
 */

export const BUG_TICKET_DEFS: SettingDef[] = ([
  { key: 'bugs.tickets', label: 'Tickety na Discordzie ze zgłoszeń', labelEn: 'Discord tickets from reports',
    description: 'Każde nowe zgłoszenie ze strony dostaje ticket na Discordzie, a odpowiedzi idą w obie strony. Potrzebuje tokenu bota (kategoria Discord) i działającego bota. Wyłączone: zgłoszenia są tylko na stronie.',
    descriptionEn: 'Every new report from the site gets a ticket on Discord, and replies go both ways. Needs the bot\'s token (Discord category) and the bot running. Off: reports live only on the site.', type: 'bool', default: true },
  { key: 'bugs.fromDiscord', label: 'Zgłoszenia z Discorda na stronie', labelEn: 'Reports from Discord on the site',
    description: 'Kategoria „Zgłoś błąd” w panelu ticketów na Discordzie otwiera formularz, a z niego powstaje prywatne zgłoszenie na stronie z ticketem. Wyłączone: powstaje zwykły ticket, widoczny tylko na Discordzie.',
    descriptionEn: 'The "Zgłoś błąd" category of the ticket panel on Discord opens a form, which makes a private report on the site with a ticket. Off: it makes a plain ticket, seen only on Discord.', type: 'bool', default: true },
  { key: 'bugs.openPerPlayer', label: 'Otwarte zgłoszenia na gracza', labelEn: 'Open reports per player',
    description: 'Ile niezamkniętych zgłoszeń może mieć jeden gracz (każde to osobny kanał na Discordzie).',
    descriptionEn: 'How many reports one player may have open (each is a channel of its own on Discord).', type: 'int', default: 5, min: 1, max: 50 },
  { key: 'bugs.transcriptDays', label: 'Przechowywanie rozmów z ticketów (/rozmowa)', labelEn: 'Ticket talks kept (/rozmowa)',
    description: 'Ile dni działa link do zapisu rozmowy, który gracz dostaje po zamknięciu ticketu na Discordzie. Rozmowę widzi tylko on (po zalogowaniu) i zespół.',
    descriptionEn: 'How many days the link to the talk works that a player gets when their Discord ticket closes. Only they (signed in) and the team can see it.', type: 'duration', default: 30, min: 1, max: 365, unit: 'dni' },
] as Omit<SettingDef, 'category'>[]).map((d) => ({ ...d, category: 'bugs' }));

export const isActive = (status: string) => status === 'open' || status === 'confirmed';
const SNOWFLAKE = /^\d{15,20}$/;
/** The author of a report from Discord whose player has no account here (never empty: an empty author would match visitors who are not signed in). */
export const UNLINKED = 'discord:';
const newer = (a: string, b: string) => BigInt(a) > BigInt(b || '0');
/** A task other than opening the ticket is given up after this many tries (about a day). */
const TRIES = 30;

export interface BugTicketDeps {
  db: Db;
  settings: Settings;
  publicUrl: string;
  body: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
  fail: (status: number, code: string) => never;
  /** Lets only the bot in (botLog.ts). */
  botAuth: (req: http.IncomingMessage) => void;
  /** Admins and support. */
  isTeam: (uuid: string) => boolean;
  /** The person's most important rank. */
  topRank: (uuid: string) => { name: string; color: string } | undefined;
  /** The player has an answer from someone else (a notification). */
  replied: (bug: Bug) => void;
}

type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;
interface Task { id: number; bugId: number; kind: 'open' | 'comment' | 'status' | 'delete'; data: string; tries: number }

export function createBugTickets(deps: BugTicketDeps) {
  const { db, settings, fail } = deps;
  const sql: DatabaseSync = db.sql;
  sql.exec(`
CREATE TABLE IF NOT EXISTS bug_outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, bug_id INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', tries INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS bug_outbox_bug ON bug_outbox(bug_id, id);
`);

  // ---------- the bot waiting for work ----------

  const waiting = new Set<() => void>();
  const wake = () => { for (const go of [...waiting]) go(); };
  const wait = (req: http.IncomingMessage, ms: number) => new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      waiting.delete(done);
      req.socket.off('close', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    waiting.add(done);
    req.socket.once('close', done);
  });

  const put = (bugId: number, kind: Task['kind'], data: object = {}) => {
    sql.prepare('INSERT INTO bug_outbox (bug_id, kind, data) VALUES (?, ?, ?)').run(bugId, kind, JSON.stringify(data));
    wake();
  };
  const drop = (id: number) => sql.prepare('DELETE FROM bug_outbox WHERE id = ?').run(id);
  /** The report has a ticket, or one on its way. */
  const hasTicket = (bug: Bug) => !!bug.channel || !!sql.prepare("SELECT 1 FROM bug_outbox WHERE bug_id = ? AND kind = 'open'").get(bug.id);
  const discordIds = (uuid: string) => (uuid.startsWith(UNLINKED) ? [uuid.slice(UNLINKED.length)] : (sql.prepare("SELECT subject FROM identities WHERE provider = 'discord' AND uuid = ? ORDER BY rowid").all(uuid) as { subject: string }[]).map((r) => r.subject));
  /** Reports from Discord whose players have linked it since: from now on their own. */
  const claim = () => {
    // the talks of closed tickets too, or a deleted account would leave them behind
    for (const [table, column] of [['bugs', 'author'], ['ticket_transcripts', 'owner']]) {
      const mine = `FROM identities WHERE provider = 'discord' AND subject = substr(${table}.${column}, ${UNLINKED.length + 1})`;
      sql.prepare(`UPDATE ${table} SET ${column} = (SELECT uuid ${mine}) WHERE ${column} LIKE '${UNLINKED}%' AND EXISTS (SELECT 1 ${mine})`).run();
    }
  };

  /** What the bot has to know for one task; undefined when there is nothing left to do (a reply taken back meanwhile). */
  function describe(task: Task): object | undefined {
    const data = JSON.parse(task.data) as { comment?: number; closed?: boolean; channel?: string; message?: string };
    const bug = db.bug(task.bugId);
    const base = { id: task.id, kind: task.kind, bug: task.bugId, channel: bug?.channel || data.channel || '' };
    if (task.kind === 'open') {
      if (!bug || bug.channel || !isActive(bug.status)) return undefined;
      const site = deps.publicUrl.replace(/\/$/, '');
      return {
        ...base, title: bug.title, body: bug.body, author: bug.authorHandle ?? bug.authorName, fromDiscord: !!bug.authorName, discordIds: discordIds(bug.author), details: JSON.parse(bug.details || '{}'),
        version: bug.version, os: bug.os, url: `${site}/zgloszenia/${bug.id}`, logUrl: bug.logId ? `${site}/logi/${bug.logId}` : '',
      };
    }
    // without a ticket there is nowhere to say it
    if (!base.channel) return undefined;
    if (task.kind === 'comment') {
      const c = db.bugComments(task.bugId).find((x) => x.id === data.comment);
      if (!c) return undefined;
      const staff = !!c.staff || deps.isTeam(c.author);
      const rank = staff ? deps.topRank(c.author) : undefined;
      // Discord fetches the picture itself, so it needs the whole address
      const avatar = c.authorAvatar?.startsWith('/') ? deps.publicUrl.replace(/\/$/, '') + c.authorAvatar : c.authorAvatar ?? '';
      return { ...base, author: c.authorHandle ?? '', avatar, staff, rank: rank?.name, color: rank?.color, body: c.body };
    }
    if (task.kind === 'status') return { ...base, closed: !!data.closed, status: bug?.status ?? 'removed' };
    return { ...base, message: data.message };
  }

  /** The next task of each report (they go in order: no reply before its ticket). */
  function work(): object[] {
    const rows = sql.prepare(`SELECT id, bug_id AS bugId, kind, data, tries FROM bug_outbox o
      WHERE id = (SELECT MIN(id) FROM bug_outbox WHERE bug_id = o.bug_id) AND next_at <= ? ORDER BY id LIMIT 10`).all(Date.now()) as unknown as Task[];
    const out: object[] = [];
    let dropped = false;
    for (const row of rows) {
      const task = describe(row);
      if (task) out.push(task);
      else {
        drop(row.id);
        dropped = true;
      }
    }
    // what stood behind a task that is no longer needed
    return !out.length && dropped ? work() : out;
  }

  const openTickets = () => (sql.prepare("SELECT id AS bug, author, channel, ticket_last AS last FROM bugs WHERE channel != '' AND status IN ('open', 'confirmed')").all() as { bug: number; author: string; channel: string; last: string }[])
    .map(({ author, ...t }) => ({ ...t, discordIds: discordIds(author) }));

  function bot(req: http.IncomingMessage) {
    deps.botAuth(req);
    if (!settings.bool('bugs.tickets')) fail(503, 'tickets_off');
  }
  const ticketOf = (id: string) => {
    const bug = db.bug(Number(id));
    return bug?.channel ? bug : fail(404, 'not_found');
  };

  const routes: [string, RegExp, Handler][] = [
    ['GET', /^\/v1\/bot\/bugs$/, async (req, _p, url) => {
      bot(req);
      claim();
      let tasks = work();
      const seconds = Math.min(25, Number(url.searchParams.get('wait')) || 0);
      if (!tasks.length && seconds > 0) {
        await wait(req, seconds * 1000);
        tasks = work();
      }
      return { work: tasks, open: openTickets() };
    }],
    // the form on Discord
    ['POST', /^\/v1\/bot\/bugs$/, async (req) => {
      bot(req);
      if (!settings.bool('bugs.fromDiscord')) fail(403, 'from_discord_off');
      const b = await deps.body(req);
      const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      const from = String(b.discordId ?? ''), title = text(b.title, 120), body = text(b.body, 7500), link = text(b.log, 200);
      if (!SNOWFLAKE.test(from) || !title || !body) fail(400, 'bad_request');
      const linked = db.owner('discord', from);
      const author = linked ?? UNLINKED + from;
      if (db.openBugs(author) >= settings.num('bugs.openPerPlayer')) fail(409, 'too_many_open');
      const log = /([A-Za-z0-9]{10})\/?$/.exec(link)?.[1] ?? '';
      const logId = log && db.sharedLog(log) ? log : '';
      // not one of our logs: what they pasted stays in the text
      const id = db.addBug({ author, authorName: text(b.name, 40) || 'Discord', title, body: link && !logId ? `${body}\n\nLog: ${link}` : body, logId, version: text(b.version, 60), os: '' });
      put(id, 'open');
      return { bug: id, linked: !!linked, url: `${deps.publicUrl.replace(/\/$/, '')}/zgloszenia/${id}` };
    }],
    ['POST', /^\/v1\/bot\/bugs\/work\/(\d+)$/, async (req, [id]) => {
      bot(req);
      const b = await deps.body(req);
      const task = sql.prepare('SELECT id, bug_id AS bugId, kind, data, tries FROM bug_outbox WHERE id = ?').get(Number(id)) as Task | undefined;
      if (!task) return { ok: true };
      if (b.gone === true) {
        // the ticket's channel was deleted on Discord: the report goes on, on the site only
        sql.prepare("UPDATE bugs SET channel = '' WHERE id = ?").run(task.bugId);
        sql.prepare('DELETE FROM bug_outbox WHERE bug_id = ?').run(task.bugId);
      } else if (b.ok === true) {
        if (task.kind === 'open' && SNOWFLAKE.test(String(b.channel))) {
          sql.prepare('UPDATE bugs SET channel = ?, ticket_last = ? WHERE id = ?').run(String(b.channel), String(b.channel), task.bugId);
          // closed while the ticket was being made
          const bug = db.bug(task.bugId);
          if (!bug || !isActive(bug.status)) put(task.bugId, 'status', { closed: true, channel: String(b.channel) });
        }
        if (task.kind === 'comment' && SNOWFLAKE.test(String(b.message))) {
          const comment = (JSON.parse(task.data) as { comment: number }).comment;
          // taken back while it was being posted
          if (!sql.prepare('UPDATE bug_comments SET discord_id = ? WHERE id = ?').run(String(b.message), comment).changes) put(task.bugId, 'delete', { message: String(b.message) });
        }
        drop(task.id);
      } else {
        if (task.kind !== 'open' && task.tries + 1 >= TRIES) drop(task.id);
        else {
          sql.prepare('UPDATE bug_outbox SET tries = tries + 1, next_at = ?, error = ? WHERE id = ?')
            .run(Date.now() + Math.min(60, 2 ** task.tries) * 60_000, String(b.error ?? '').slice(0, 300), task.id);
        }
        console.error(`zgłoszenie #${task.bugId} na Discordzie (${task.kind}):`, String(b.error ?? '').slice(0, 300));
      }
      return { ok: true };
    }],
    // a message written in the ticket
    ['POST', /^\/v1\/bot\/bugs\/(\d+)\/comments$/, async (req, [id]) => {
      bot(req);
      const b = await deps.body(req);
      const bug = ticketOf(id);
      const message = String(b.message ?? ''), from = String(b.discordId ?? '');
      if (!SNOWFLAKE.test(message)) fail(400, 'bad_message');
      // sent twice (the bot was cut off before the answer came)
      if (!newer(message, bug.ticketLast)) return { ok: true };
      sql.prepare('UPDATE bugs SET ticket_last = ? WHERE id = ?').run(message, bug.id);
      const text = String(b.body ?? '').trim().slice(0, 4000);
      if (!text) return { ok: true };
      const author = db.owner('discord', from) ?? '';
      db.addBugComment(bug.id, author, text, { name: String(b.name ?? '').slice(0, 40), staff: b.staff === true, discordId: message });
      if ((author || UNLINKED + from) !== bug.author) deps.replied(bug);
      return { ok: true };
    }],
    // closed or opened again with the ticket's buttons or /ticket
    ['POST', /^\/v1\/bot\/bugs\/(\d+)\/status$/, async (req, [id]) => {
      bot(req);
      const closed = (await deps.body(req)).closed === true;
      const bug = ticketOf(id);
      if (isActive(bug.status) === closed) db.setBugStatus(bug.id, closed ? 'closed' : 'open');
      return { ok: true };
    }],
  ];

  return {
    routes,
    botRunning: () => waiting.size > 0,
    /** A new report: its ticket. */
    opened(bug: Bug) {
      if (settings.bool('bugs.tickets')) put(bug.id, 'open');
    },
    commented(bug: Bug, comment: number) {
      if (hasTicket(bug)) put(bug.id, 'comment', { comment });
    },
    /** A reply deleted on the site goes from the ticket too. */
    uncommented(bug: Bug, message: string) {
      if (bug.channel && message) put(bug.id, 'delete', { message });
    },
    changed(bug: Bug, before: string) {
      if (isActive(bug.status) === isActive(before)) return;
      if (hasTicket(bug)) put(bug.id, 'status', { closed: !isActive(bug.status) });
      // closed before the bot made its ticket, and opened again: the ticket now
      else if (bug.private && isActive(bug.status) && settings.bool('bugs.tickets')) put(bug.id, 'open');
    },
    /** The report itself deleted: its ticket is closed (a channel is deleted only by hand, on Discord). */
    removed(bug: Bug) {
      sql.prepare('DELETE FROM bug_outbox WHERE bug_id = ?').run(bug.id);
      if (bug.channel) put(bug.id, 'status', { closed: true, channel: bug.channel });
    },
    /** What the report's player sees about the ticket. */
    about(bug: Bug) {
      const guild = settings.str('discordRoles.guildId').trim();
      return {
        state: bug.channel ? 'open' : hasTicket(bug) ? 'waiting' : '',
        url: bug.channel && SNOWFLAKE.test(guild) ? `https://discord.com/channels/${guild}/${bug.channel}` : '',
        linked: discordIds(bug.author).length > 0,
      };
    },
    close: wake,
  };
}
