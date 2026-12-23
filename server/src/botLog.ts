import { createHmac, timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Settings } from './settings.ts';

/**
 * The Discord bot (SlashClient-discord, a program of its own) signs in with a key made from its token, and
 * sends what it writes to its console here, so the admin reads it in the panel ("Konsola bota") without
 * getting on the server. The newest KEEP lines stay, for KEEP_DAYS at most.
 */

const KEEP = 3000;
const KEEP_DAYS = 14;

/** The key the bot signs in with: made from its own token, which both sides already have. */
export const botKey = (token: string) => createHmac('sha256', token).update('slashclient-bugs').digest('hex');

export interface BotLogDeps {
  sql: DatabaseSync;
  settings: Settings;
  /** Throws unless an admin asks. */
  admin: (req: http.IncomingMessage) => string;
  body: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
  fail: (status: number, code: string) => never;
}
type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;

export function createBotLog({ sql, settings, admin, body, fail }: BotLogDeps) {
  sql.exec('CREATE TABLE IF NOT EXISTS bot_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, error INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL)');
  /** When the bot last asked for anything (0: not since the server's start). */
  let seenAt = 0;

  /** Lets only the bot in. */
  function auth(req: http.IncomingMessage) {
    const token = settings.str('discordRoles.botToken');
    if (!token) fail(503, 'no_bot_token');
    const given = Buffer.from(String(req.headers.authorization ?? '').replace(/^Bearer /, ''));
    const key = Buffer.from(botKey(token));
    if (given.length !== key.length || !timingSafeEqual(given, key)) fail(401, 'unauthorized');
    seenAt = Date.now();
  }

  const routes: [string, RegExp, Handler][] = [
    ['POST', /^\/v1\/bot\/log$/, async (req) => {
      auth(req);
      const { lines } = await body(req);
      if (!Array.isArray(lines)) fail(400, 'bad_request');
      const add = sql.prepare('INSERT INTO bot_log (at, error, text) VALUES (?, ?, ?)');
      const now = Date.now();
      for (const raw of (lines as unknown[]).slice(0, 200)) {
        const l = (raw && typeof raw === 'object' ? raw : {}) as { at?: unknown; error?: unknown; text?: unknown };
        const text = typeof l.text === 'string' ? l.text.slice(0, 2000) : '';
        // the bot's clock, unless it is off
        const at = Number(l.at);
        if (text) add.run(at > now - KEEP_DAYS * 86_400_000 && at <= now + 60_000 ? Math.round(at) : now, l.error === true ? 1 : 0, text);
      }
      sql.prepare('DELETE FROM bot_log WHERE id <= (SELECT MAX(id) FROM bot_log) - ? OR at < ?').run(KEEP, now - KEEP_DAYS * 86_400_000);
      return { ok: true };
    }],
    // `after`: only what came since that line (the panel's refresh); newest last
    ['GET', /^\/v1\/admin\/bot-log$/, (req, _p, url) => {
      admin(req);
      const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0));
      const lines = sql.prepare('SELECT id, at, error, text FROM bot_log WHERE id > ? ORDER BY id DESC LIMIT 1000').all(after).reverse();
      return { lines, seenAt, hasToken: !!settings.str('discordRoles.botToken') };
    }],
  ];
  return { routes, auth };
}
