import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { isActive, type createBugTickets } from './bugTickets.ts';
import type { Bug, Db } from './db.ts';

/**
 * Shared logs and the bug tracker. A log is sent by the launcher (already cleaned of tokens and
 * paths), kept packed next to the database for LOG_DAYS and shown at /logi/<id>. Bug reports
 * are written by signed-in players, may point at a log, and are seen and answered only by their author
 * and the team (reports from before that stay public), here or in a ticket on Discord (bugTickets.ts).
 */

export const MAX_LOG = 4 * 1024 * 1024;
/** A log sent without an account is smaller: anyone can send one. */
export const MAX_ANONYMOUS_LOG = 1024 * 1024;
/** Bytes of logs taken a day, all together and from one account or address (the disk is shared with everything else). */
export const LOGS_PER_DAY = 2 * 1024 * 1024 * 1024;
export const LOGS_PER_DAY_EACH = 64 * 1024 * 1024;
export const LOG_DAYS = 90;
export const STATUSES = ['open', 'confirmed', 'fixed', 'closed', 'duplicate'] as const;
/** What the launcher sends for a report waits this long for the player to sign in and write it. */
export const DRAFT_DAYS = 7;
const LOG_ID = /^[A-Za-z0-9]{10}$/;
const DRAFT_ID = /^[A-Za-z0-9_-]{22}$/;

/** What the launcher knows about the game and the computer; everything is optional. */
const DETAILS = ['launcher', 'game', 'loader', 'java', 'memory', 'os', 'cpu', 'gpu', 'ram', 'screen'] as const;
export type BugDetails = Partial<Record<(typeof DETAILS)[number], string>> & { mods?: string[] };
export function cleanDetails(raw: unknown): BugDetails {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: BugDetails = {};
  for (const k of DETAILS) if (str(r[k], 120)) out[k] = str(r[k], 120);
  if (Array.isArray(r.mods)) out.mods = r.mods.map((m) => str(m, 100)).filter(Boolean).slice(0, 400);
  return out;
}
const pack = promisify(gzip);
const unpack = promisify(gunzip);

/** A rank as the report's page and the bot show it. */
export interface TopRank { name: string; nameEn: string; color: string; icon?: string }

export interface TrackerContext {
  db: Db;
  dir: string;
  authed: (req: http.IncomingMessage) => string;
  isAdmin: (userId: string) => boolean;
  /** Admins and support: they see and answer every report. */
  isTeam: (userId: string) => boolean;
  /** The person's most important rank, next to a team member's answer. */
  topRank: (userId: string) => TopRank | undefined;
  tickets: ReturnType<typeof createBugTickets>;
  /** Open reports one player may have. */
  openPerPlayer: () => number;
  /** The player has an answer from the team. */
  replied: (bug: Bug) => void;
  body: (req: http.IncomingMessage, atLeastKb?: number) => Promise<Record<string, unknown>>;
  /** Throws (429) when this caller sent too much lately. */
  limit: (key: string) => void;
  /** The same for opening a shared log (logs.viewsPerMinute). */
  limitViews?: (key: string) => void;
  clientIp: (req: http.IncomingMessage) => string;
  fail: (status: number, code: string) => never;
  /** The admin panel's settings, read when used: days a log is kept, the largest log. */
  logDays?: () => number;
  maxLog?: () => number;
  /** The largest log from someone without an account, and the bytes a day (all, and per account or address). */
  maxAnonymousLog?: () => number;
  dailyBytes?: () => number;
  dailyBytesEach?: () => number;
  /** Free bytes on the logs' disk and the floor kept free there (storage.minFreeMb): below it no log is taken. */
  diskFree?: (dir: string) => Promise<number>;
  minFreeBytes?: () => number;
}

type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;

async function text(req: http.IncomingMessage, fail: TrackerContext['fail'], max = MAX_LOG): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  // the rest of a too big log is read and dropped, so the launcher gets the answer
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= max) chunks.push(chunk);
  }
  if (size > max) fail(413, 'too_large');
  return Buffer.concat(chunks).toString('utf8');
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export function trackerRoutes(ctx: TrackerContext): { routes: [string, RegExp, Handler][]; cleanup: () => Promise<void>; removeOwner: (uuid: string) => Promise<void> } {
  const { db } = ctx;
  const logDays = () => ctx.logDays?.() ?? LOG_DAYS;
  mkdirSync(ctx.dir, { recursive: true });
  const fileOf = (id: string) => path.join(ctx.dir, `${id}.log.gz`);
  const optionalUser = (req: http.IncomingMessage) => (req.headers.authorization ? ctx.authed(req) : '');
  db.sql.exec("CREATE TABLE IF NOT EXISTS bug_drafts (id TEXT PRIMARY KEY, log_id TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)");
  const draft = (id: string) => (DRAFT_ID.test(id) ? db.sql.prepare('SELECT log_id AS logId, details FROM bug_drafts WHERE id = ?').get(id) as { logId: string; details: string } | undefined : undefined);
  /** The report, for someone who may see it. */
  const bugFor = (id: string, me: string) => {
    const bug = db.bug(Number(id)) ?? ctx.fail(404, 'not_found');
    if (bug.private && bug.author !== me && !(me && ctx.isTeam(me))) ctx.fail(403, 'private');
    return bug;
  };
  const shown = ({ ticketLast: _last, channel: _channel, details, private: hidden, ...bug }: Bug) => ({ ...bug, private: !!hidden, details: JSON.parse(details || '{}') as BugDetails });
  /** Bytes of logs taken today: all, and per sender (an account, or an address without one); a new day starts afresh. */
  let day = { at: 0, total: 0, each: new Map<string, number>() };
  const today = () => {
    const d = Math.floor(Date.now() / 86_400_000);
    if (day.at !== d) day = { at: d, total: 0, each: new Map() };
    return day;
  };
  /** Answers from the team (admins and support) stand out on the page. */
  const comments = (bugId: number) => db.bugComments(bugId).map(({ authorRole: _role, discordId, staff, ...c }) => {
    const team = !!staff || ctx.isTeam(c.author);
    return { ...c, discord: !!c.name, staff: team, rank: team ? ctx.topRank(c.author) : undefined };
  });

  const routes: [string, RegExp, Handler][] = [
    // ---- logs ----
    ['POST', /^\/v1\/logs$/, async (req) => {
      const ip = ctx.clientIp(req);
      ctx.limit(`log:${ip}`);
      const owner = optionalUser(req);
      const max = ctx.maxLog?.() ?? MAX_LOG;
      const log = await text(req, ctx.fail, owner ? max : Math.min(max, ctx.maxAnonymousLog?.() ?? MAX_ANONYMOUS_LOG));
      if (!log.trim()) ctx.fail(400, 'empty');
      // nobody fills the server's disk with logs: a day's share for all and for each sender, and the free space kept
      const size = Buffer.byteLength(log);
      const d = today();
      const sender = owner || `ip:${ip}`;
      if (d.total + size > (ctx.dailyBytes?.() ?? LOGS_PER_DAY) || (d.each.get(sender) ?? 0) + size > (ctx.dailyBytesEach?.() ?? LOGS_PER_DAY_EACH)) ctx.fail(429, 'daily_limit');
      // taken before waiting for the disk, so logs sent at the same time cannot all slip under the share
      const take = (n: number) => {
        d.total += n;
        d.each.set(sender, (d.each.get(sender) ?? 0) + n);
      };
      take(size);
      try {
        if (ctx.diskFree && (await ctx.diskFree(ctx.dir).catch(() => Infinity)) - size < (ctx.minFreeBytes?.() ?? 0)) ctx.fail(507, 'storage_full');
        let id: string;
        do id = randomBytes(8).toString('base64url').replace(/[-_]/g, '').padEnd(10, 'x').slice(0, 10);
        while (db.sharedLog(id));
        await writeFile(fileOf(id), await pack(log));
        db.addLog(id, owner, size, log.split('\n').length);
        return { id, url: `/logi/${id}`, expiresAt: Date.now() + logDays() * 86_400_000 };
      } catch (e) {
        take(-size);
        throw e;
      }
    }],
    ['GET', /^\/v1\/logs\/(\w+)$/, async (req, [id]) => {
      ctx.limitViews?.(`log-view:${ctx.clientIp(req)}`);
      const log = LOG_ID.test(id) ? db.sharedLog(id) : undefined;
      if (!log) ctx.fail(404, 'not_found');
      const data = await readFile(fileOf(id)).catch(() => ctx.fail(404, 'not_found'));
      return { id, size: log.size, lines: log.lines, createdAt: log.createdAt, expiresAt: log.createdAt + logDays() * 86_400_000, text: (await unpack(data)).toString('utf8') };
    }],

    // the admin panel: every log players sent, and taking one down
    ['GET', /^\/v1\/admin\/logs$/, (req, _p, url) => {
      const me = ctx.authed(req);
      if (!ctx.isAdmin(me)) ctx.fail(403, 'not_admin');
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      return { ...db.logs(str(url.searchParams.get('q'), 60), 50, offset), offset, limit: 50, days: logDays() };
    }],
    ['DELETE', /^\/v1\/admin\/logs\/(\w+)$/, async (req, [id]) => {
      const me = ctx.authed(req);
      if (!ctx.isAdmin(me)) ctx.fail(403, 'not_admin');
      if (!LOG_ID.test(id) || !db.sharedLog(id)) ctx.fail(404, 'not_found');
      await rm(fileOf(id), { force: true });
      db.removeLog(id);
      db.log(me, 'log_remove', id);
      return { ok: true };
    }],

    // ---- bugs ----
    ['GET', /^\/v1\/bugs$/, (req, _p, url) => {
      const status = url.searchParams.get('status') ?? '';
      if (status && !(STATUSES as readonly string[]).includes(status)) ctx.fail(400, 'bad_status');
      const page = Math.max(0, Number(url.searchParams.get('page')) || 0);
      const viewer = optionalUser(req);
      const { bugs, total } = db.bugs(status, str(url.searchParams.get('q'), 100), 30, page * 30, viewer && ctx.isTeam(viewer) ? null : viewer);
      // the list shows the start of each report only
      return { bugs: bugs.map((b) => ({ ...shown(b), details: undefined, body: b.body.slice(0, 240) })), total, page, pageSize: 30 };
    }],
    ['GET', /^\/v1\/bugs\/(\d+)$/, (req, [id]) => {
      const me = optionalUser(req);
      const bug = bugFor(id, me);
      const team = !!me && ctx.isTeam(me), mine = bug.author === me;
      return {
        bug: shown(bug), comments: comments(bug.id), canModerate: !!me && ctx.isAdmin(me), canSetStatus: team,
        canReply: !!me && (!bug.private || team || isActive(bug.status)), canClose: mine && !!bug.private && isActive(bug.status),
        ticket: bug.private && (team || mine) ? ctx.tickets.about(bug) : undefined,
      };
    }],
    // "Zgłoś błąd" in the launcher: what it knows, kept until the player has signed in on the site and written the rest
    ['POST', /^\/v1\/bugs\/drafts$/, async (req) => {
      ctx.limit(`draft:${ctx.clientIp(req)}`);
      // up to 400 mod names
      const b = await ctx.body(req, 64);
      const logId = str(b.logId, 10);
      if (logId && (!LOG_ID.test(logId) || !db.sharedLog(logId))) ctx.fail(400, 'bad_log');
      const id = randomBytes(16).toString('base64url');
      db.sql.prepare('INSERT INTO bug_drafts (id, log_id, details, created_at) VALUES (?, ?, ?, ?)').run(id, logId, JSON.stringify(cleanDetails(b.details)), Date.now());
      return { id };
    }],
    ['GET', /^\/v1\/bugs\/drafts\/([\w-]+)$/, (req, [id]) => {
      ctx.limitViews?.(`draft-view:${ctx.clientIp(req)}`);
      const d = draft(id) ?? ctx.fail(404, 'not_found');
      return { logId: d.logId, details: JSON.parse(d.details) as BugDetails };
    }],
    ['POST', /^\/v1\/bugs$/, async (req) => {
      const me = ctx.authed(req);
      ctx.limit(`bug:${me}`);
      const b = await ctx.body(req);
      const title = str(b.title, 120), body = str(b.body, 8000), logId = str(b.logId, 10);
      if (title.length < 4) ctx.fail(400, 'title_too_short');
      if (body.length < 10) ctx.fail(400, 'body_too_short');
      if (logId && (!LOG_ID.test(logId) || !db.sharedLog(logId))) ctx.fail(400, 'bad_log');
      if (db.openBugs(me) >= ctx.openPerPlayer()) ctx.fail(409, 'too_many_open');
      const from = draft(str(b.draft, 30));
      const details = from && b.withDetails !== false ? JSON.parse(from.details) as BugDetails : {};
      const id = db.addBug({ author: me, title, body, logId, version: str(b.version, 40) || (details.launcher ?? ''), os: details.os || str(b.os, 60), details: Object.keys(details).length ? JSON.stringify(details) : '' });
      if (from) db.sql.prepare('DELETE FROM bug_drafts WHERE id = ?').run(str(b.draft, 30));
      const bug = db.bug(id)!;
      ctx.tickets.opened(bug);
      return { bug: shown(bug) };
    }],
    ['POST', /^\/v1\/bugs\/(\d+)\/comments$/, async (req, [id]) => {
      const me = ctx.authed(req);
      ctx.limit(`bug:${me}`);
      const body = str((await ctx.body(req)).body, 4000);
      if (!body) ctx.fail(400, 'empty');
      const bug = bugFor(id, me);
      if (bug.private && !isActive(bug.status) && !ctx.isTeam(me)) ctx.fail(409, 'closed');
      ctx.tickets.commented(bug, db.addBugComment(bug.id, me, body));
      if (bug.private && bug.author !== me) ctx.replied(bug);
      return { comments: comments(bug.id) };
    }],
    ['PATCH', /^\/v1\/bugs\/(\d+)$/, async (req, [id]) => {
      const me = ctx.authed(req);
      const status = str((await ctx.body(req)).status, 20);
      const bug = bugFor(id, me);
      // the author may close their own report, as they may close its ticket
      if (!ctx.isTeam(me) && !(bug.author === me && bug.private && isActive(bug.status) && status === 'closed')) ctx.fail(403, 'not_admin');
      if (!(STATUSES as readonly string[]).includes(status)) ctx.fail(400, 'bad_status');
      db.setBugStatus(bug.id, status);
      if (ctx.isTeam(me)) db.log(me, 'bug_status', `#${bug.id}`, status);
      const now = db.bug(bug.id)!;
      ctx.tickets.changed(now, bug.status);
      return { bug: shown(now) };
    }],
    ['DELETE', /^\/v1\/bugs\/(\d+)$/, (req, [id]) => {
      const me = ctx.authed(req);
      const bug = bugFor(id, me);
      // the author may take a report back while nobody has answered it
      if (!ctx.isAdmin(me) && !(bug.author === me && bug.comments === 0)) ctx.fail(403, 'forbidden');
      db.removeBug(bug.id);
      ctx.tickets.removed(bug);
      if (ctx.isAdmin(me)) db.log(me, 'bug_remove', `#${bug.id}`, bug.title);
      return { ok: true };
    }],
    ['DELETE', /^\/v1\/bugs\/(\d+)\/comments\/(\d+)$/, (req, [id, commentId]) => {
      const me = ctx.authed(req);
      const bug = bugFor(id, me);
      const comment = db.bugComments(bug.id).find((c) => c.id === Number(commentId)) ?? ctx.fail(404, 'not_found');
      if (!ctx.isAdmin(me) && comment.author !== me) ctx.fail(403, 'forbidden');
      db.removeBugComment(comment.id);
      ctx.tickets.uncommented(bug, comment.discordId);
      return { comments: comments(bug.id) };
    }],
  ];

  /** Drops logs past their time, with their files. */
  async function cleanup() {
    db.sql.prepare('DELETE FROM bug_drafts WHERE created_at < ?').run(Date.now() - DRAFT_DAYS * 86_400_000);
    for (const id of db.oldLogs(Date.now() - logDays() * 86_400_000)) {
      await rm(fileOf(id), { force: true });
      db.removeLog(id);
    }
  }

  /** A deleted account's shared logs, with their files (a bug report's log stays for its time). */
  async function removeOwner(uuid: string) {
    // the reports stay for the team, without the player's name on Discord and what they said about the computer
    db.sql.prepare("UPDATE bugs SET details = '', author_name = '' WHERE author = ?").run(uuid);
    // (written on Discord before linking it, those have no account: any name in their own reports that is not the team's)
    db.sql.prepare("UPDATE bug_comments SET name = '' WHERE author = ? OR (author = '' AND staff = 0 AND bug_id IN (SELECT id FROM bugs WHERE author = ?))").run(uuid, uuid);
    for (const id of db.ownedLogs(uuid)) {
      await rm(fileOf(id), { force: true });
      db.removeLog(id);
    }
  }

  return { routes, cleanup, removeOwner };
}
