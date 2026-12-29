import type http from 'node:http';
import type { Db } from './db.ts';
import { CAPES, ITEMS, capeSetting, item, mayWear, priceOf, supporterLevel } from './cosmetics.ts';
import { MAX_SUPPORTER_LEVEL, SUPPORTER_SCHEMA, setSupporterLevel } from './supporterItems.ts';
import { STATS_PERIODS, type AdminStats } from './adminStats.ts';

/** How long the dashboard's numbers from the database are kept before they are counted again ("Odśwież" counts them now). */
export const STATS_CACHE_MS = 45_000;

/**
 * The admin panel's API, under /v1/admin. Only accounts with the admin role (or listed in
 * ADMIN_HANDLES) get in; every change is written to the admin log.
 */

export interface AdminContext {
  db: Db;
  /** The admin's id, or throws 401/403. */
  admin: (req: http.IncomingMessage) => string;
  body: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
  fail: (status: number, code: string) => never;
  /** Handles that are admins by configuration (they cannot lose the role in the panel). */
  configAdmins: Set<string>;
  /** Signs the account out everywhere right away (open launchers included). */
  kick: (userId: string) => void;
  /** Players connected now and Minecraft players in a game with the launcher. */
  live: () => { online: number; inGame: number };
  /** What a player wears changed: players who see them in game are told (coalesced). */
  cosmeticsChanged?: (userId: string) => void;
  /** The old one-rank API: the player keeps only this given rank ('' = none); false for a rank that cannot be given (ranks.ts). */
  setRank?: (userId: string, rank: string, by: string) => boolean;
  /** Every rank a player holds now, for the list (ranks.ts). */
  ranksOf?: (userId: string) => string[];
  /** A player's supporter level for cosmetics (payments/support.ts) and their rank colour, for who may keep an item. */
  supporterLevel?: (userId: string) => number;
  badge?: (u: { id: string; role: string; handle: string }) => string | readonly string[];
  /** The dashboard's further numbers (adminStats.ts). */
  stats?: AdminStats;
  /** Deletes an account keeping a snapshot to restore it from, and the files it left (adminAccount.ts). */
  deleteAccount?: (userId: string, by: string) => Promise<void>;
}

/** The longest reason of a ban (the player sees it). */
export const MAX_BAN_REASON = 300;

type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;

export function adminRoutes(ctx: AdminContext): [string, RegExp, Handler][] {
  const { db } = ctx;
  const userOr404 = (id: string) => db.adminUser(id) ?? ctx.fail(404, 'not_found');
  const withConfig = <T extends { id: string; handle: string; role: string }>(u: T) => ({ ...u, configAdmin: ctx.configAdmins.has(u.handle.toLowerCase()), ...(ctx.ranksOf ? { ranks: ctx.ranksOf(u.id) } : {}) });
  db.sql.exec(SUPPORTER_SCHEMA);
  const statsCache = new Map<number, { at: number; value: Record<string, unknown> }>();
  /** An item comes off a player: the account's cape or slot, and every Minecraft account's own set. */
  const takeOff = (userId: string, id: string) => {
    const user = db.user(userId);
    if (!user) return;
    if (user.cape === id) db.setCape(userId, '');
    if (Object.values(user.loadout).includes(id)) db.setLoadout(userId, Object.fromEntries(Object.entries(user.loadout).filter(([, v]) => v !== id)));
    for (const m of db.minecraftAccounts(userId)) {
      if (m.loadout && Object.values(m.loadout).includes(id)) db.setCharacterLoadout(userId, m.uuid, Object.fromEntries(Object.entries(m.loadout).filter(([, v]) => v !== id)));
    }
  };

  /** An account admin by configuration is changed only by another such admin. */
  const guarded = (me: string, user: { handle: string }) => ctx.configAdmins.has(user.handle.toLowerCase()) && !ctx.configAdmins.has(userOr404(me).handle.toLowerCase());
  /** The admin and the account, for a change: 403 for an account that is protected from this admin. */
  const forChange = (req: http.IncomingMessage, id: string) => {
    const me = ctx.admin(req);
    const user = userOr404(id);
    if (guarded(me, user)) ctx.fail(403, 'config_admin');
    return { me, user };
  };

  return [
    // the dashboard: `days` (7, 30 or 90, else 30) is the period of the charts and of the period's numbers;
    // what comes from the database is counted at most every STATS_CACHE_MS, unless `fresh=1`
    ['GET', /^\/v1\/admin\/stats$/, (req, _p, url) => {
      ctx.admin(req);
      const asked = Number(url.searchParams.get('days'));
      const days = (STATS_PERIODS as readonly number[]).includes(asked) ? asked : 30;
      const now = Date.now();
      let hit = statsCache.get(days);
      if (!hit || url.searchParams.get('fresh') === '1' || now - hit.at >= STATS_CACHE_MS) {
        hit = { at: now, value: { ...db.stats(now - 7 * 86_400_000), signups: db.signupsPerDay(days), ...(ctx.stats?.stored(days) ?? {}) } };
        statsCache.set(days, hit);
      }
      return { ...hit.value, ...ctx.live(), ...(ctx.stats ? { now: ctx.stats.live() } : {}), days, countedAt: hit.at };
    }],
    ['GET', /^\/v1\/admin\/users$/, (req, _p, url) => {
      ctx.admin(req);
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 64);
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const { users, total } = db.listUsers(q, limit, offset);
      return { users: users.map(withConfig), total };
    }],
    ['GET', /^\/v1\/admin\/users\/([\w-]+)$/, (req, [id]) => {
      const me = ctx.admin(req);
      const user = userOr404(id);
      return { ...withConfig(user), protected: guarded(me, user), grants: db.grants(id) };
    }],
    ['POST', /^\/v1\/admin\/users\/([\w-]+)$/, async (req, [id]) => {
      const { me, user } = forChange(req, id);
      const { banned, banReason, banUntil, role, cape, rank } = await ctx.body(req);
      // a ban may say why (the player sees it when signing in) and end on its own (`banUntil`, ms; 0 or none = for good);
      // sent again for a banned account, it changes the reason or the end
      if (banReason !== undefined && (typeof banReason !== 'string' || banReason.length > MAX_BAN_REASON)) ctx.fail(400, 'bad_reason');
      if (banUntil !== undefined && banUntil !== null && banUntil !== 0 && (typeof banUntil !== 'number' || !Number.isSafeInteger(banUntil) || banUntil <= Date.now())) ctx.fail(400, 'bad_until');
      const reason = typeof banReason === 'string' ? banReason.trim() : '';
      const until = typeof banUntil === 'number' ? banUntil : 0;
      const banText = () => `${reason || 'bez powodu'}${until ? `, do ${new Date(until).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}`;
      if (typeof banned === 'boolean' && banned !== user.banned) {
        if (id === me) ctx.fail(400, 'self');
        if (banned && ctx.configAdmins.has(user.handle.toLowerCase())) ctx.fail(400, 'config_admin');
        db.setBanned(id, banned, reason, until);
        if (banned) ctx.kick(id);
        db.log(me, banned ? 'ban' : 'unban', user.handle, banned ? banText() : '', id);
      } else if (banned === true && user.banned && (banReason !== undefined || banUntil !== undefined)) {
        db.setBanned(id, true, reason, until);
        db.log(me, 'ban_edit', user.handle, banText(), id);
      }
      if (typeof role === 'string') {
        if (role !== 'admin' && role !== '') ctx.fail(400, 'bad_role');
        // an admin from ADMIN_HANDLES stays one, whatever the database says
        if (role === '' && ctx.configAdmins.has(user.handle.toLowerCase())) ctx.fail(400, 'config_admin');
        if (role === '' && id === me) ctx.fail(400, 'self');
        if (role !== user.role) {
          db.setRole(id, role);
          db.log(me, role ? 'make_admin' : 'remove_admin', user.handle);
        }
      }
      // one given rank for the player (the panel gives several through ranks.ts; this stays for the old API)
      if (typeof rank === 'string' && rank !== user.rank) {
        if (ctx.setRank) {
          if (!ctx.setRank(id, rank, me)) ctx.fail(400, 'bad_rank');
        } else {
          if (!['', 'support', 'partner', 'friend', 'friend_pink'].includes(rank)) ctx.fail(400, 'bad_rank');
          db.setRank(id, rank);
        }
        db.log(me, 'set_rank', user.handle, rank || '—');
      }
      // the admin may give any cape, also an exclusive one without a grant
      if (typeof cape === 'string' && cape !== user.cape) {
        if (cape !== '' && !CAPES.includes(cape)) ctx.fail(400, 'bad_cape');
        db.setCape(id, cape);
        db.log(me, 'set_cape', user.handle, cape || '—');
      }
      // the role, rank, a ban or the cape change what the player shows in game
      ctx.cosmeticsChanged?.(id);
      return { ...withConfig(userOr404(id)), grants: db.grants(id) };
    }],
    ['POST', /^\/v1\/admin\/users\/([\w-]+)\/logout$/, (req, [id]) => {
      const { me, user } = forChange(req, id);
      db.removeSessions(id);
      ctx.kick(id);
      db.log(me, 'logout', user.handle);
      return { ok: true };
    }],
    ['DELETE', /^\/v1\/admin\/users\/([\w-]+)$/, async (req, [id]) => {
      const me = ctx.admin(req);
      const user = userOr404(id);
      if (id === me) ctx.fail(400, 'self');
      if (ctx.configAdmins.has(user.handle.toLowerCase())) ctx.fail(400, 'config_admin');
      // with a snapshot to restore from and the files it left (adminAccount.ts)
      if (ctx.deleteAccount) {
        await ctx.deleteAccount(id, me);
        return { ok: true, restorable: true };
      }
      ctx.kick(id);
      db.deleteUser(id);
      db.log(me, 'delete', user.handle, user.name, id);
      return { ok: true };
    }],

    // -- cosmetics --
    ['GET', /^\/v1\/admin\/cosmetics$/, (req) => {
      ctx.admin(req);
      const settings = db.cosmeticSettings();
      const worn = db.wornCounts();
      const all = ITEMS.map((i) => ({ ...capeSetting(settings, i.id), name: i.name, slot: i.slot, rank: i.rank, frames: i.frames, wearing: worn[i.id] ?? 0, grantees: db.grantees(i.id),
        // supporters only from this tier level now, and cosmetics.ts's (supporterItems.ts)
        supporter: supporterLevel(settings, i), supporterDefault: i.supporter ?? 0 }));
      // `capes` for the panel before 0.8
      return { capes: all.filter((i) => i.slot === 'cape'), items: all };
    }],
    ['POST', /^\/v1\/admin\/cosmetics\/(\w+)$/, async (req, [id]) => {
      const me = ctx.admin(req);
      const it = item(id);
      if (!it) ctx.fail(404, 'not_found');
      const now = capeSetting(db.cosmeticSettings(), id);
      const { enabled, exclusive } = await ctx.body(req);
      const next = { enabled: typeof enabled === 'boolean' ? enabled : now.enabled, exclusive: typeof exclusive === 'boolean' ? exclusive : now.exclusive };
      db.setCosmetic(id, next.enabled, next.exclusive);
      // who may not wear it any more takes it off
      // admins keep it: they may wear everything
      const isAdmin = (uuid: string) => {
        const u = db.user(uuid);
        return !!u && (u.role === 'admin' || ctx.configAdmins.has(u.handle.toLowerCase()));
      };
      const clear = (exceptGranted: boolean) => (it!.slot === 'cape' ? db.clearCape(id, exceptGranted, isAdmin) : db.clearItem(id, exceptGranted, isAdmin));
      if (!next.enabled) clear(false);
      else if (next.exclusive) clear(true);
      db.log(me, 'cape_settings', id, `${next.enabled ? 'włączona' : 'wyłączona'}${next.exclusive ? ', ekskluzywna' : ''}`);
      return { ...next, id };
    }],
    // "tylko dla wspierających od poziomu N": { level: 0..100 } (0 = for everyone), null = as cosmetics.ts has it
    ['POST', /^\/v1\/admin\/cosmetics\/(\w+)\/supporter$/, async (req, [id]) => {
      const me = ctx.admin(req);
      const it = item(id) ?? ctx.fail(404, 'not_found');
      const { level } = await ctx.body(req);
      if (level !== null && (typeof level !== 'number' || !Number.isInteger(level) || level < 0 || level > MAX_SUPPORTER_LEVEL)) ctx.fail(400, 'bad_level');
      // a rank's item and one only an achievement gives have their own lock
      if (level && (it.rank || it.achievement)) ctx.fail(400, 'not_for_supporters');
      const before = supporterLevel(db.cosmeticSettings(), it);
      setSupporterLevel(db.sql, id, level === null || level === (it.supporter ?? 0) ? undefined : (level as number));
      const settings = db.cosmeticSettings();
      const now = supporterLevel(settings, it);
      // who may not wear it any more takes it off (a grant of the item, admins and supporters of that level keep it)
      let removed = 0;
      if (now > before) {
        for (const uuid of db.wearers(id)) {
          const u = db.user(uuid);
          if (!u || mayWear(settings, db.grants(uuid), id, it.slot, ctx.badge?.(u) ?? (u.role === 'admin' ? 'admin' : ''), ctx.supporterLevel?.(uuid) ?? 0)) continue;
          takeOff(uuid, id);
          removed++;
          ctx.cosmeticsChanged?.(uuid);
        }
      }
      db.log(me, 'cosmetic_supporter', id, `${before ? `od poziomu ${before}` : 'dla wszystkich'} → ${now ? `od poziomu ${now}` : 'dla wszystkich'}${removed ? `, zdjęto u ${removed}` : ''}`);
      return { id, supporter: now, supporterDefault: it.supporter ?? 0, removed };
    }],
    ['POST', /^\/v1\/admin\/cosmetics\/(\w+)\/grants$/, async (req, [id]) => {
      const me = ctx.admin(req);
      if (!item(id)) ctx.fail(404, 'not_found');
      const { handle } = await ctx.body(req);
      const user = typeof handle === 'string' ? db.userByHandle(handle.replace(/^@/, '')) : undefined;
      if (!user) ctx.fail(404, 'no_such_user');
      db.grant(user.id, id);
      db.log(me, 'grant', user.handle, id);
      return { grantees: db.grantees(id) };
    }],
    ['DELETE', /^\/v1\/admin\/cosmetics\/(\w+)\/grants\/([\w-]+)$/, (req, [id, userId]) => {
      const me = ctx.admin(req);
      const user = userOr404(userId);
      db.revoke(userId, id);
      // what was granted alone (exclusive, another rank's, earned or bought) comes off with the grant
      const it = item(id);
      // (an admin keeps it: admins may wear everything)
      const admin = user.role === 'admin' || ctx.configAdmins.has(user.handle.toLowerCase());
      if (it && !admin && (capeSetting(db.cosmeticSettings(), id).exclusive || it.rank || it.achievement || it.price || priceOf(db.cosmeticSettings(), id))) {
        if (user.cape === id) db.setCape(userId, '');
        if (Object.values(user.loadout).includes(id)) db.setLoadout(userId, Object.fromEntries(Object.entries(user.loadout).filter(([, v]) => v !== id)));
        for (const m of db.minecraftAccounts(userId)) {
          if (m.loadout && Object.values(m.loadout).includes(id)) db.setCharacterLoadout(userId, m.uuid, Object.fromEntries(Object.entries(m.loadout).filter(([, v]) => v !== id)));
        }
      }
      ctx.cosmeticsChanged?.(userId);
      db.log(me, 'revoke', user.handle, id);
      return { grantees: db.grantees(id) };
    }],

    ['GET', /^\/v1\/admin\/log$/, (req) => {
      ctx.admin(req);
      return { entries: db.logEntries(200) };
    }],
  ];
}
