import type http from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';
import { cleanSharing, PositionSharingStore, type PositionSharing } from './positions.ts';
import { statements } from './statements.ts';

/**
 * Who may join a world the player opened to LAN, through the relay (/v1/lan): all friends (as it always was),
 * only the ones picked, or nobody; whether the player is asked first; and how many friends at once. Kept on the
 * account and checked here, so no launcher gets around it. The player's own other game always gets in.
 */

export interface LanRules extends PositionSharing { ask: boolean; /** Friends at once through SlashClient; 0: no limit. */ max: number }
/** What the game says about its open world; the port is for the admin panel only. */
export interface LanWorld { name: string; players: number; max: number; /** Its game's version: the launcher's presence may be about another of its games. */ version?: string; port?: number }

/** More than this many friends at once is as good as no limit. */
const MAX_GUESTS = 100;
const whole = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;

/** The world from a launcher's message; an older launcher says nothing about it. */
export function cleanWorld(raw: unknown): LanWorld | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const w = raw as Record<string, unknown>;
  // eslint-disable-next-line no-control-regex
  const name = typeof w.name === 'string' ? w.name.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|§./g, '').trim().slice(0, 64) : '';
  return {
    name, players: whole(w.players, 10_000) ? w.players as number : 0, max: whole(w.max, 10_000) ? w.max as number : 0,
    ...(typeof w.version === 'string' && /^[\w. -]{1,32}$/.test(w.version) ? { version: w.version } : {}),
    ...(whole(w.port, 65_535) && w.port ? { port: w.port as number } : {}),
  };
}

interface Deps {
  db: Db;
  authed: (req: http.IncomingMessage) => string;
  body: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
  /** The player's own open world, as they see it from another game. */
  worldOf: (userId: string) => unknown;
  /** The rules changed: friends see the world, or stop seeing it. */
  changed: (userId: string) => void;
  /** The player's answer to a friend who asked to join; false when nobody asks. */
  answer: (host: string, guest: string, ok: boolean) => boolean;
  fail: (status: number, code: string) => never;
}

export function lanRules(deps: Deps) {
  const { db, authed, body, fail } = deps;
  const sql: DatabaseSync = db.sql;
  const who = new PositionSharingStore(sql, 'lan_sharing', () => 'all');
  sql.exec('CREATE TABLE IF NOT EXISTS lan_options (uuid TEXT PRIMARY KEY REFERENCES users(uuid) ON DELETE CASCADE, ask INTEGER NOT NULL DEFAULT 0, max INTEGER NOT NULL DEFAULT 0)');

  const get = (userId: string): LanRules => {
    const o = statements(sql)('SELECT ask, max FROM lan_options WHERE uuid = ?').get(userId) as { ask: number; max: number } | undefined;
    return { ...who.get(userId), ask: !!o?.ask, max: o?.max ?? 0 };
  };
  /** May this player join (and see) the host's world? */
  const lets = (host: string, guest: string, rules = get(host)) => host === guest
    || (rules.mode === 'all' || (rules.mode === 'some' && rules.friends.includes(guest))) && db.areFriends(host, guest);

  type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;
  const routes: [string, RegExp, Handler][] = [
    ['GET', /^\/v1\/me\/lan-rules$/, (req) => {
      const me = authed(req);
      return { rules: get(me), world: deps.worldOf(me) ?? null };
    }],
    ['POST', /^\/v1\/me\/lan-rules$/, async (req) => {
      const me = authed(req);
      const raw = await body(req);
      const next = cleanSharing(raw);
      if (!next || typeof raw.ask !== 'boolean' || !whole(raw.max, MAX_GUESTS)) return fail(400, 'bad_request');
      const friends = new Set(db.friends(me).map((f) => f.id));
      // the friends picked stay picked while the choice is another one
      next.friends = (raw.friends === undefined ? who.get(me).friends : next.friends).filter((id) => friends.has(id));
      who.set(me, next);
      sql.prepare('INSERT INTO lan_options (uuid, ask, max) VALUES (?, ?, ?) ON CONFLICT (uuid) DO UPDATE SET ask = excluded.ask, max = excluded.max').run(me, raw.ask ? 1 : 0, raw.max as number);
      deps.changed(me);
      return { rules: get(me), world: deps.worldOf(me) ?? null };
    }],
    ['POST', /^\/v1\/me\/lan-answer$/, async (req) => {
      const me = authed(req);
      const { from, ok } = await body(req);
      if (typeof from !== 'string' || typeof ok !== 'boolean') return fail(400, 'bad_request');
      if (!deps.answer(me, from, ok)) return fail(404, 'not_found');
      return { ok: true };
    }],
  ];
  return { routes, get, lets };
}
