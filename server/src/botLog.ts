import { createHmac, timingSafeEqual } from 'node:crypto';
import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { SettingDef, Settings } from './settings.ts';

/**
 * The Discord bot (SlashClient-discord, a program of its own) signs in with a key made from its token, and
 * sends what it writes to its console here, so the admin reads it in the panel ("Bot Discord") without
 * getting on the server. The newest KEEP lines stay, for KEEP_DAYS at most.
 *
 * It also asks every few seconds how it should look (POST /v1/bot/config) and says how it is doing.
 */

export const BOT_SETTING_DEFS: SettingDef[] = ([
  { key: 'bot.presence', label: 'Kropka przy bocie', labelEn: 'The bot\'s presence',
    description: 'online — zielona, idle — żółty księżyc, dnd — czerwona (nie przeszkadzać), invisible — bot wygląda na wyłączonego.',
    descriptionEn: 'online — green, idle — a yellow moon, dnd — red (do not disturb), invisible — the bot looks switched off.', type: 'enum', options: ['online', 'idle', 'dnd', 'invisible'], default: 'online' },
  { key: 'bot.status', label: 'Status bota', labelEn: 'The bot\'s status',
    description: 'Tekst pod nickiem bota na Discordzie. Discord nie pokazuje w nim emoji serwera. Puste: bez statusu.',
    descriptionEn: 'The text under the bot\'s name on Discord. Discord shows no custom emoji there. Empty: no status.', type: 'string', default: 'Minecraft, tylko lepiej.', maxLength: 128 },
  { key: 'bot.about', label: 'O mnie bota', labelEn: 'The bot\'s About me',
    description: 'Opis w profilu bota. {nazwa} wstawia emoji bota (lista w zakładce „Bot Discord”). Discord przyjmuje 400 znaków, a emoji liczy się za 25. Puste: opis zostaje taki, jaki jest.',
    descriptionEn: 'The text in the bot\'s profile. {name} puts in one of the bot\'s emoji (listed in the "Bot Discord" tab). Discord takes 400 characters, an emoji counts as 25. Empty: the text stays as it is.', type: 'string', multiline: true, default: '', maxLength: 400 },
] as Omit<SettingDef, 'category'>[]).map((d) => ({ ...d, category: 'discord' }));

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
  audit: (who: string, action: string, target: string) => void;
}
type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;

export function createBotLog({ sql, settings, admin, body, fail, audit }: BotLogDeps) {
  sql.exec('CREATE TABLE IF NOT EXISTS bot_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, error INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL)');
  /** When the bot last asked for anything (0: not since the server's start). */
  let seenAt = 0;
  /** What the bot said about itself last. */
  let info: Record<string, unknown> | undefined;
  /** An admin asked for a restart; the bot is told once, then the system starts it again. */
  let restart = false;
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);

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
    ['POST', /^\/v1\/bot\/config$/, async (req) => {
      auth(req);
      const b = await body(req);
      info = {
        tag: text(b.tag, 60), servers: count(b.servers), members: count(b.members),
        ping: count(b.ping), startedAt: count(b.startedAt), about: text(b.about, 600), problem: text(b.problem, 300),
        emojis: (Array.isArray(b.emojis) ? b.emojis : []).filter((e): e is string => typeof e === 'string' && /^\w{1,32}$/.test(e)).slice(0, 200),
        // their pictures at Discord, for the panel's buttons (an older bot does not say)
        emojiIds: Object.fromEntries(Object.entries(b.emojiIds && typeof b.emojiIds === 'object' ? b.emojiIds : {}).filter(([n, id]) => /^\w{1,32}$/.test(n) && /^\d{15,20}$/.test(String(id))).slice(0, 200)),
      };
      const answer = { presence: settings.str('bot.presence'), status: settings.str('bot.status'), about: settings.str('bot.about'), restart };
      restart = false;
      return answer;
    }],
    ['POST', /^\/v1\/admin\/bot\/restart$/, (req) => {
      const me = admin(req);
      if (Date.now() - seenAt > 100_000) fail(409, 'bot_offline');
      restart = true;
      audit(me, 'bot_restart', 'Discord');
      return { ok: true };
    }],
    ['POST', /^\/v1\/bot\/log$/, async (req) => {
      auth(req);
      const { lines } = await body(req);
      if (!Array.isArray(lines)) fail(400, 'bad_request');
      const add = sql.prepare('INSERT INTO bot_log (at, error, text) VALUES (?, ?, ?)');
      const now = Date.now();
      for (const raw of (lines as unknown[]).slice(0, 200)) {
        const l = (raw && typeof raw === 'object' ? raw : {}) as { at?: unknown; error?: unknown; text?: unknown };
        const line = text(l.text, 2000);
        // the bot's clock, unless it is off
        const at = Number(l.at);
        if (line) add.run(at > now - KEEP_DAYS * 86_400_000 && at <= now + 60_000 ? Math.round(at) : now, l.error === true ? 1 : 0, line);
      }
      sql.prepare('DELETE FROM bot_log WHERE id <= (SELECT MAX(id) FROM bot_log) - ? OR at < ?').run(KEEP, now - KEEP_DAYS * 86_400_000);
      return { ok: true };
    }],
    // `after`: only what came since that line (the panel's refresh); newest last
    ['GET', /^\/v1\/admin\/bot-log$/, (req, _p, url) => {
      admin(req);
      const after = Math.max(0, Math.floor(Number(url.searchParams.get('after')) || 0));
      const lines = sql.prepare('SELECT id, at, error, text FROM bot_log WHERE id > ? ORDER BY id DESC LIMIT 1000').all(after).reverse();
      return {
        lines, seenAt, hasToken: !!settings.str('discordRoles.botToken'), info,
        settings: {
          presence: settings.str('bot.presence'), status: settings.str('bot.status'), about: settings.str('bot.about'),
          tickets: settings.bool('bugs.tickets'), fromDiscord: settings.bool('bugs.fromDiscord'), roles: settings.bool('discordRoles.enabled'),
        },
      };
    }],
  ];
  return { routes, auth };
}
