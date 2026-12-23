import { randomBytes } from 'node:crypto';
import type http from 'node:http';
import { UNLINKED } from './bugTickets.ts';
import type { Db } from './db.ts';
import type { Settings } from './settings.ts';

/**
 * The talk of a closed Discord ticket, on a page of its own (/rozmowa/<id>). The bot sends it when a ticket
 * closes and gives its player the link. Only that player, signed in to the account with that Discord linked,
 * and the team can read it; the address alone opens nothing. It is gone after `bugs.transcriptDays`.
 *
 * A ticket of a bug report needs no copy: the bot gets the report's address.
 */

const ID = /^[\w-]{22}$/;
const MAX_MESSAGES = 1000;

interface Message { at: number; name: string; body: string; bot: boolean; staff: boolean; avatar?: string; rank?: object }
type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;

export interface TranscriptDeps {
  db: Db;
  settings: Settings;
  publicUrl: string;
  body: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
  fail: (status: number, code: string) => never;
  botAuth: (req: http.IncomingMessage) => void;
  isTeam: (userId: string) => boolean;
  topRank: (userId: string) => object | undefined;
  authed: (req: http.IncomingMessage) => string;
}

export function createTicketTranscripts(deps: TranscriptDeps) {
  const { db, settings, fail } = deps;
  const sql = db.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS ticket_transcripts (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', messages TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL)");
  const site = deps.publicUrl.replace(/\/$/, '');
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const expires = (createdAt: number) => createdAt + settings.num('bugs.transcriptDays') * 86_400_000;
  const get = (id: string) => (ID.test(id) ? sql.prepare('SELECT name, owner, messages, created_at AS createdAt FROM ticket_transcripts WHERE id = ?').get(id) as { name: string; owner: string; messages: string; createdAt: number } | undefined : undefined);

  /** `author`: their Discord id; with `site` (a reply sent from the site) the name is their account's. */
  function clean(m: Record<string, unknown>): Message {
    const name = text(m.name, 80);
    const uuid = m.bot === true ? undefined : m.site === true ? db.userByHandle(name)?.id : db.owner('discord', String(m.author ?? ''));
    const staff = m.staff === true || (!!uuid && deps.isTeam(uuid));
    return {
      at: Number(m.at) || 0, name, body: text(m.body, 6000), bot: m.bot === true, staff,
      avatar: (uuid && db.user(uuid)?.avatar) || undefined, rank: staff && uuid ? deps.topRank(uuid) : undefined,
    };
  }

  const routes: [string, RegExp, Handler][] = [
    // a ticket is closing: where its talk will be, and whether its player has an account to see it with;
    // `id` when the bot has to send it (in parts, a talk may be longer than one request)
    ['POST', /^\/v1\/bot\/transcripts$/, async (req) => {
      deps.botAuth(req);
      const b = await deps.body(req);
      const bug = db.bug(Number(b.bug) || 0);
      if (bug) return { url: `${site}/zgloszenia/${bug.id}`, linked: !!db.user(bug.author) };
      const player = db.owner('discord', String(b.owner ?? ''));
      const id = randomBytes(16).toString('base64url');
      sql.prepare('INSERT INTO ticket_transcripts (id, name, owner, created_at) VALUES (?, ?, ?, ?)')
        .run(id, text(b.name, 100), player ?? UNLINKED + text(b.owner, 20), Date.now());
      return { id, url: `${site}/rozmowa/${id}`, linked: !!player };
    }],
    ['POST', /^\/v1\/bot\/transcripts\/([\w-]+)$/, async (req, [id]) => {
      deps.botAuth(req);
      const { messages } = await deps.body(req);
      const t = get(id) ?? fail(404, 'not_found');
      const all = [...JSON.parse(t.messages) as Message[], ...(Array.isArray(messages) ? messages : []).map(clean)].slice(0, MAX_MESSAGES);
      sql.prepare('UPDATE ticket_transcripts SET messages = ? WHERE id = ?').run(JSON.stringify(all), id);
      return { ok: true };
    }],
    ['GET', /^\/v1\/transcripts\/([\w-]+)$/, (req, [id]) => {
      const me = deps.authed(req);
      const t = get(id);
      if (!t || expires(t.createdAt) < Date.now()) return fail(404, 'not_found');
      const claimed = t.owner.startsWith(UNLINKED) && db.owner('discord', t.owner.slice(UNLINKED.length)) === me;
      if (t.owner !== me && !claimed && !deps.isTeam(me)) fail(403, 'private');
      // Discord linked since: from now on their own (and gone with their account)
      if (claimed) sql.prepare('UPDATE ticket_transcripts SET owner = ? WHERE id = ?').run(me, id);
      return { name: t.name, createdAt: t.createdAt, expiresAt: expires(t.createdAt), messages: JSON.parse(t.messages) as Message[] };
    }],
  ];

  return {
    routes,
    cleanup: () => void sql.prepare('DELETE FROM ticket_transcripts WHERE created_at < ?').run(Date.now() - settings.num('bugs.transcriptDays') * 86_400_000),
    removeOwner: (uuid: string) => void sql.prepare('DELETE FROM ticket_transcripts WHERE owner = ?').run(uuid),
  };
}
