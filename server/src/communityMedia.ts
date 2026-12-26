import { randomBytes } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync } from 'node:fs';
import { readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import type http from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream';
import type { DatabaseSync } from 'node:sqlite';
import { withDefaults } from './settings.ts';
import { uploadSlots, type UploadSlot } from './uploadSlots.ts';
import { cleanOverrides, effective, type ChatMediaLimits, type LimitsView, type OverrideStore } from './chatMediaLimits.ts';
import { statements } from './statements.ts';

/**
 * Pictures and polls in a community's chat (server 0.9.30+).
 *
 * Pictures: the community chat is not end-to-end encrypted (communityStore.ts), so its pictures
 * are not either. The launcher scales a picture down and makes it a JPEG; this server takes only a
 * JPEG it can read through (markers, a frame with sane sides, a scan, the end), keeps just what is
 * needed to show it (the metadata goes: EXIF with the camera and GPS, comments, thumbnails, any
 * trailing bytes) and serves it to the community's members only. The message that carries it has
 * a short text ("[Zdjęcie]") that older launchers show instead. A deleted message's picture goes
 * with it; pictures past `imageDays` leave the message with `image.expired`.
 *
 * The Multimedia panel (server 0.9.36+): a channel's pictures newest first; a picture taken down
 * without its message by its sender, or by a moderator who may delete the sender's messages (in the
 * moderation log as `image_delete`), leaves `image.removed` (and `expired`, which older launchers
 * show). Each community has a store of its own (chatMediaLimits.ts): pictures kept at once, their
 * bytes, pictures per member a day; its admins may lower the panel's limits for it.
 *
 * Polls: a message whose text is a readable fallback (the question and the options, for older
 * launchers and the game's notifications) and a poll beside it: 2–10 options, one or several
 * choices, an optional end. Members vote and may change their vote until it ends or the author
 * (or a moderator) closes it; every change goes to the members connected as `community-poll`.
 */

export interface CommunityMediaLimits {
  /** Largest picture (a JPEG made by the launcher). */
  imageBytes: number;
  /** Pictures one player may send in all communities per day. */
  imagesPerDay: number;
  /** How long a picture is kept (the message stays). */
  imageDays: number;
  /** The longest a picture's side may be (the launcher sends at most 1920). */
  imageSide: number;
  /** A poll may run at most this long. */
  pollDays: number;
}
export const COMMUNITY_MEDIA_LIMITS: CommunityMediaLimits = { imageBytes: 4 * 1024 * 1024, imagesPerDay: 100, imageDays: 365, imageSide: 4096, pollDays: 30 };

export const POLL_OPTIONS = { min: 2, max: 10 };
export const POLL_QUESTION_MAX = 300;
export const POLL_OPTION_MAX = 80;
/** An upload no message took goes after this long. */
const ORPHAN_MS = 3_600_000;
const IMAGE_ID = /^[\w-]{22}$/;

// ---------- JPEG ----------

/** Frames a browser and the game show: baseline, extended and progressive (Huffman). */
const SOF = new Set([0xc0, 0xc1, 0xc2]);
/** Frames we do not take (lossless, hierarchical, arithmetic coding). */
const OTHER_SOF = new Set([0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/**
 * A JPEG with its metadata left out, and its size; undefined when it is not a whole JPEG we take.
 * Kept: the tables, the frame, the scans, a plain JFIF header (no thumbnail) and Adobe's colour
 * marker; everything else (APP1 EXIF/XMP, APP2 ICC, APP13 IPTC, comments, bytes after the end) goes.
 */
export function cleanJpeg(data: Buffer, maxSide = COMMUNITY_MEDIA_LIMITS.imageSide): { jpeg: Buffer; width: number; height: number } | undefined {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return undefined;
  const out: Buffer[] = [data.subarray(0, 2)];
  let width = 0, height = 0, scans = 0;
  let i = 2;
  for (;;) {
    if (i + 1 >= data.length || data[i] !== 0xff) return undefined;
    // fill bytes before a marker
    while (i + 1 < data.length && data[i + 1] === 0xff) i++;
    if (i + 1 >= data.length) return undefined;
    const marker = data[i + 1];
    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, 0xd9]));
      break;
    }
    // markers without a length do not belong here
    if (marker === 0x00 || marker === 0x01 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) return undefined;
    if (i + 4 > data.length) return undefined;
    const length = data.readUInt16BE(i + 2);
    if (length < 2 || i + 2 + length > data.length) return undefined;
    const segment = data.subarray(i, i + 2 + length);
    if (OTHER_SOF.has(marker)) return undefined;
    if (SOF.has(marker)) {
      if (width || length < 8) return undefined;
      height = data.readUInt16BE(i + 5);
      width = data.readUInt16BE(i + 7);
      const components = data[i + 9];
      if (data[i + 4] !== 8 || (components !== 1 && components !== 3) || length !== 8 + components * 3) return undefined;
      if (!width || !height || width > maxSide || height > maxSide) return undefined;
    }
    // only what draws the picture is kept (tables, restart interval, frame, scans): any other segment may carry data
    let keep = marker === 0xdb || marker === 0xc4 || marker === 0xdd || marker === 0xda || SOF.has(marker);
    // JFIF without a thumbnail; Adobe's marker says how the colours were stored
    if (marker === 0xe0) keep = length === 16 && segment.toString('latin1', 4, 9) === 'JFIF\0' && segment[16] === 0 && segment[17] === 0;
    if (marker === 0xee) keep = length === 14 && segment.toString('latin1', 4, 9) === 'Adobe';
    if (keep) out.push(segment);
    i += 2 + length;
    if (marker === 0xda) {
      if (!width) return undefined;
      scans++;
      // the coded data runs to the next marker that is not a stuffed 0xFF or a restart
      let j = i;
      while (j + 1 < data.length) {
        if (data[j] === 0xff) {
          const n = data[j + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) {
            j += 2;
            continue;
          }
          if (n === 0xff) {
            j++;
            continue;
          }
          break;
        }
        j++;
      }
      if (j + 1 >= data.length) return undefined;
      out.push(data.subarray(i, j));
      i = j;
    }
  }
  if (!width || !scans) return undefined;
  return { jpeg: Buffer.concat(out), width, height };
}

// ---------- polls ----------

export interface PollDraft { question: string; options: string[]; multiple: boolean; endsAt: number | null }

const oneLine = (s: unknown, max: number): string | undefined => {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  return t && t.length <= max && !/[\u0000-\u001f\u007f]/.test(t) ? t : undefined;
};

/** A poll from a request, or the reason it cannot be one. */
export function cleanPoll(raw: unknown, now = Date.now(), maxDays = COMMUNITY_MEDIA_LIMITS.pollDays): PollDraft | 'bad_poll' | 'bad_poll_end' {
  if (!raw || typeof raw !== 'object') return 'bad_poll';
  const r = raw as Record<string, unknown>;
  const question = oneLine(r.question, POLL_QUESTION_MAX);
  if (!question || !Array.isArray(r.options) || r.options.length < POLL_OPTIONS.min || r.options.length > POLL_OPTIONS.max) return 'bad_poll';
  const options = r.options.map((o) => oneLine(o, POLL_OPTION_MAX));
  if (options.some((o) => !o) || new Set(options.map((o) => o!.toLowerCase())).size !== options.length) return 'bad_poll';
  if (r.multiple !== undefined && typeof r.multiple !== 'boolean') return 'bad_poll';
  let endsAt: number | null = null;
  if (r.endsAt !== undefined && r.endsAt !== null) {
    // at least a minute from now, at most `maxDays`
    if (typeof r.endsAt !== 'number' || !Number.isSafeInteger(r.endsAt) || r.endsAt < now + 60_000 || r.endsAt > now + maxDays * 86_400_000) return 'bad_poll_end';
    endsAt = r.endsAt;
  }
  return { question, options: options as string[], multiple: r.multiple === true, endsAt };
}

/** What older launchers (and notifications) show instead of the poll. */
export function pollFallback(p: Pick<PollDraft, 'question' | 'options'>, lang: unknown): string {
  const en = lang === 'en';
  return [`📊 ${en ? 'Poll' : 'Ankieta'}: ${p.question}`, ...p.options.map((o) => `• ${o}`),
    en ? '(Vote in the SlashClient launcher.)' : '(Zagłosuj w launcherze SlashClient.)'].join('\n');
}

export const pictureFallback = (lang: unknown) => (lang === 'en' ? '[Picture]' : '[Zdjęcie]');

export interface PollView {
  question: string; options: { text: string; votes: number }[]; multiple: boolean; voters: number;
  endsAt?: number; closed?: true; closedAt?: number; mine?: number[];
}
export interface ImageView { id: string; w: number; h: number; size: number; expired?: true; removed?: true }

// ---------- the data ----------

interface ImageRow { id: string; community: string; channel: string; owner: string; size: number; width: number; height: number; createdAt: number; messageId: number | null; gone: number; removedAt: number | null; removedBy: string | null }
interface PollRow { messageId: number; community: string; channel: string; question: string; options: string; multiple: number; endsAt: number | null; closedAt: number | null; closedBy: string | null }

export class CommunityMediaStore {
  private readonly sql: DatabaseSync;

  constructor(sql: DatabaseSync) {
    this.sql = sql;
    sql.exec(`
CREATE TABLE IF NOT EXISTS community_images (id TEXT PRIMARY KEY, community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE, channel_id TEXT NOT NULL,
  owner TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, created_at INTEGER NOT NULL, message_id INTEGER, gone INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS community_images_message ON community_images(message_id);
CREATE INDEX IF NOT EXISTS community_images_owner ON community_images(owner, created_at);
CREATE TABLE IF NOT EXISTS community_polls (message_id INTEGER PRIMARY KEY REFERENCES community_messages(id) ON DELETE CASCADE, community_id TEXT NOT NULL, channel_id TEXT NOT NULL,
  question TEXT NOT NULL, options TEXT NOT NULL, multiple INTEGER NOT NULL DEFAULT 0, ends_at INTEGER, closed_at INTEGER, closed_by TEXT);
CREATE TABLE IF NOT EXISTS community_poll_votes (message_id INTEGER NOT NULL REFERENCES community_polls(message_id) ON DELETE CASCADE, uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  option INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (message_id, uuid, option));
`);
    // taken down by its sender or a moderator, the message kept (0.9.36+)
    const columns = (sql.prepare('PRAGMA table_info(community_images)').all() as { name: string }[]).map((c) => c.name);
    if (!columns.includes('removed_at')) sql.exec('ALTER TABLE community_images ADD COLUMN removed_at INTEGER');
    if (!columns.includes('removed_by')) sql.exec('ALTER TABLE community_images ADD COLUMN removed_by TEXT');
    sql.exec('CREATE INDEX IF NOT EXISTS community_images_community ON community_images(community_id, created_at)');
  }

  private static readonly IMAGE = `id, community_id AS community, channel_id AS channel, owner, size, width, height, created_at AS createdAt, message_id AS messageId, gone, removed_at AS removedAt, removed_by AS removedBy`;

  addImage(r: Omit<ImageRow, 'messageId' | 'gone' | 'removedAt' | 'removedBy'>) {
    statements(this.sql)('INSERT INTO community_images (id, community_id, channel_id, owner, size, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(r.id, r.community, r.channel, r.owner, r.size, r.width, r.height, r.createdAt);
  }

  image(id: string): ImageRow | undefined {
    return statements(this.sql)(`SELECT ${CommunityMediaStore.IMAGE} FROM community_images WHERE id = ?`).get(id) as ImageRow | undefined;
  }

  imageOf(mid: number): ImageRow | undefined {
    return statements(this.sql)(`SELECT ${CommunityMediaStore.IMAGE} FROM community_images WHERE message_id = ?`).get(mid) as ImageRow | undefined;
  }

  /** The pictures of a page of messages, in one query. */
  imagesOf(mids: number[]): ImageRow[] {
    if (!mids.length) return [];
    return statements(this.sql)(`SELECT ${CommunityMediaStore.IMAGE} FROM community_images WHERE message_id IN (${mids.map(() => '?').join(',')})`).all(...mids) as unknown as ImageRow[];
  }

  attachImage(id: string, mid: number) {
    statements(this.sql)('UPDATE community_images SET message_id = ? WHERE id = ?').run(mid, id);
  }

  /** Pictures sent by one player since then, and their bytes. */
  sentSince(owner: string, since: number): number {
    return (statements(this.sql)('SELECT COUNT(*) AS n FROM community_images WHERE owner = ? AND created_at > ?').get(owner, since) as { n: number }).n;
  }

  /** The ids of uploads no message took, to drop. */
  stale(now: number): string[] {
    return (statements(this.sql)('SELECT id FROM community_images WHERE message_id IS NULL AND created_at < ?').all(now - ORPHAN_MS) as { id: string }[]).map((r) => r.id);
  }

  /** Pictures still kept whose message is gone with its author's account or its channel (no foreign key takes them). */
  detached(): string[] {
    return (statements(this.sql)('SELECT id FROM community_images WHERE gone = 0 AND message_id IS NOT NULL AND message_id NOT IN (SELECT id FROM community_messages)').all() as { id: string }[]).map((r) => r.id);
  }

  markGone(id: string) {
    statements(this.sql)('UPDATE community_images SET gone = 1 WHERE id = ?').run(id);
  }

  /** Taken down by someone (its file goes too): the message says so. */
  markRemoved(id: string, by: string, now = Date.now()) {
    statements(this.sql)('UPDATE community_images SET gone = 1, removed_at = ?, removed_by = ? WHERE id = ?').run(now, by, id);
  }

  /** Pictures kept in a community now (sent or about to be), and their bytes. */
  usage(community: string): { bytes: number; count: number } {
    const r = statements(this.sql)('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM community_images WHERE community_id = ? AND gone = 0').get(community) as { n: number; bytes: number };
    return { bytes: Number(r.bytes), count: Number(r.n) };
  }

  /** Pictures one member sent to one community since then. */
  sentTo(community: string, owner: string, since: number): number {
    return (statements(this.sql)('SELECT COUNT(*) AS n FROM community_images WHERE community_id = ? AND owner = ? AND created_at > ?').get(community, owner, since) as { n: number }).n;
  }

  /** A channel's pictures still there, newest first, by their message's id (messages not deleted). */
  channelImages(channel: string, before: number, limit: number): ImageRow[] {
    return statements(this.sql)(`SELECT ${CommunityMediaStore.IMAGE.split(', ').map((c) => `i.${c}`).join(', ')} FROM community_images i
      JOIN community_messages m ON m.id = i.message_id
      WHERE i.channel_id = ? AND i.gone = 0 AND m.deleted_at IS NULL AND i.message_id < ? ORDER BY i.message_id DESC LIMIT ?`).all(channel, before, limit) as unknown as ImageRow[];
  }

  /** Communities with a sent picture older than that, still kept. */
  communitiesWithOld(before: number): string[] {
    return (statements(this.sql)('SELECT community_id AS c FROM community_images WHERE gone = 0 AND message_id IS NOT NULL GROUP BY community_id HAVING MIN(created_at) < ?').all(before) as { c: string }[]).map((r) => r.c);
  }

  /** A community's sent pictures older than that, still kept. */
  oldIn(community: string, before: number): ImageRow[] {
    return statements(this.sql)(`SELECT ${CommunityMediaStore.IMAGE} FROM community_images WHERE community_id = ? AND gone = 0 AND message_id IS NOT NULL AND created_at < ?`).all(community, before) as unknown as ImageRow[];
  }

  deleteImage(id: string) {
    statements(this.sql)('DELETE FROM community_images WHERE id = ?').run(id);
  }

  /** A deleted account's pictures whose files are gone: nothing about them is kept. */
  forgetOwner(owner: string) {
    statements(this.sql)('DELETE FROM community_images WHERE owner = ? AND gone = 1').run(owner);
  }

  /** Every picture's id kept (to find files nobody needs any more). */
  imageIds(): Set<string> {
    return new Set((statements(this.sql)('SELECT id FROM community_images WHERE gone = 0').all() as { id: string }[]).map((r) => r.id));
  }

  imagesOfCommunity(community: string): string[] {
    return (statements(this.sql)('SELECT id FROM community_images WHERE community_id = ?').all(community) as { id: string }[]).map((r) => r.id);
  }

  addPoll(mid: number, community: string, channel: string, p: PollDraft) {
    statements(this.sql)('INSERT INTO community_polls (message_id, community_id, channel_id, question, options, multiple, ends_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(mid, community, channel, p.question, JSON.stringify(p.options), p.multiple ? 1 : 0, p.endsAt);
  }

  private static readonly POLL = `message_id AS messageId, community_id AS community, channel_id AS channel, question, options, multiple, ends_at AS endsAt, closed_at AS closedAt, closed_by AS closedBy`;

  poll(mid: number): (Omit<PollRow, 'options'> & { options: string[] }) | undefined {
    const r = statements(this.sql)(`SELECT ${CommunityMediaStore.POLL} FROM community_polls WHERE message_id = ?`).get(mid) as PollRow | undefined;
    return r && { ...r, options: JSON.parse(r.options) as string[] };
  }

  /** The polls of a page of messages, in one query. */
  pollsOf(mids: number[]): (Omit<PollRow, 'options'> & { options: string[] })[] {
    if (!mids.length) return [];
    return (statements(this.sql)(`SELECT ${CommunityMediaStore.POLL} FROM community_polls WHERE message_id IN (${mids.map(() => '?').join(',')})`).all(...mids) as unknown as PollRow[])
      .map((r) => ({ ...r, options: JSON.parse(r.options) as string[] }));
  }

  removePoll(mid: number) {
    statements(this.sql)('DELETE FROM community_poll_votes WHERE message_id = ?').run(mid);
    statements(this.sql)('DELETE FROM community_polls WHERE message_id = ?').run(mid);
  }

  closePoll(mid: number, by: string, now = Date.now()): boolean {
    return Number(statements(this.sql)('UPDATE community_polls SET closed_at = ?, closed_by = ? WHERE message_id = ? AND closed_at IS NULL').run(now, by, mid).changes) > 0;
  }

  /** One's votes replaced by these (none: the vote taken back). */
  vote(mid: number, uuid: string, options: number[], now = Date.now()) {
    this.sql.exec('BEGIN');
    try {
      statements(this.sql)('DELETE FROM community_poll_votes WHERE message_id = ? AND uuid = ?').run(mid, uuid);
      const add = statements(this.sql)('INSERT INTO community_poll_votes (message_id, uuid, option, at) VALUES (?, ?, ?, ?)');
      for (const o of options) add.run(mid, uuid, o, now);
      this.sql.exec('COMMIT');
    } catch (err) {
      this.sql.exec('ROLLBACK');
      throw err;
    }
  }

  counts(mid: number): { votes: Map<number, number>; voters: number } {
    const rows = statements(this.sql)('SELECT option, COUNT(*) AS n FROM community_poll_votes WHERE message_id = ? GROUP BY option').all(mid) as { option: number; n: number }[];
    const voters = (statements(this.sql)('SELECT COUNT(DISTINCT uuid) AS n FROM community_poll_votes WHERE message_id = ?').get(mid) as { n: number }).n;
    return { votes: new Map(rows.map((r) => [r.option, r.n])), voters };
  }

  /** `counts` for several polls at once. */
  countsOf(mids: number[]): Map<number, { votes: Map<number, number>; voters: number }> {
    const out = new Map<number, { votes: Map<number, number>; voters: number }>();
    if (!mids.length) return out;
    const marks = mids.map(() => '?').join(',');
    for (const r of statements(this.sql)(`SELECT message_id AS mid, COUNT(DISTINCT uuid) AS n FROM community_poll_votes WHERE message_id IN (${marks}) GROUP BY message_id`).all(...mids) as { mid: number; n: number }[]) {
      out.set(r.mid, { votes: new Map(), voters: r.n });
    }
    for (const r of statements(this.sql)(`SELECT message_id AS mid, option, COUNT(*) AS n FROM community_poll_votes WHERE message_id IN (${marks}) GROUP BY message_id, option`).all(...mids) as { mid: number; option: number; n: number }[]) {
      out.get(r.mid)?.votes.set(r.option, r.n);
    }
    return out;
  }

  /** `votesOf` for several polls at once. */
  votesIn(mids: number[], uuid: string): Map<number, number[]> {
    const out = new Map<number, number[]>();
    if (!mids.length) return out;
    for (const r of statements(this.sql)(`SELECT message_id AS mid, option FROM community_poll_votes WHERE uuid = ? AND message_id IN (${mids.map(() => '?').join(',')}) ORDER BY option`).all(uuid, ...mids) as { mid: number; option: number }[]) {
      out.set(r.mid, [...(out.get(r.mid) ?? []), r.option]);
    }
    return out;
  }

  votesOf(mid: number, uuid: string): number[] {
    return (statements(this.sql)('SELECT option FROM community_poll_votes WHERE message_id = ? AND uuid = ? ORDER BY option').all(mid, uuid) as { option: number }[]).map((r) => r.option);
  }
}

// ---------- the routes ----------

type Handler = (req: http.IncomingMessage, params: string[], url: URL) => Promise<unknown> | unknown;
type Role = 'owner' | 'admin' | 'moderator' | 'member';

/** What communities.ts lends: who is in, the channel, and telling the members. */
export interface MediaContext {
  sql: DatabaseSync;
  dir: string;
  limits?: Partial<CommunityMediaLimits>;
  authed: (req: http.IncomingMessage) => string;
  body: (req: http.IncomingMessage) => Promise<Record<string, unknown>>;
  /** The server's one count of uploads read at once per account (app.ts); its own of two when missing (tests). */
  uploadSlot?: UploadSlot;
  fail: (status: number, code: string, retryAfter?: number) => never;
  /** My membership (404 when not a member), and the channel if `me` may read it (404 otherwise). */
  reader: (community: string, channel: string, me: string) => { role: Role; mutedUntil: number };
  /** Whether `me` may write there now (the channel's role, a timeout); throws like a message would. */
  writer: (community: string, channel: string, me: string) => void;
  /** The message as the members get it (`me`: their own votes marked). */
  message: (community: string, mid: number, me?: string) => { id: number; from: string; channel: string; deleted?: boolean; author: { role?: Role } } | undefined;
  /** The same for several messages (those still there), for a page. */
  messages: (community: string, mids: number[], me: string) => { id: number; from: string; channel: string; deleted?: boolean; author: { role?: Role } }[];
  /** Whether this member may close others' polls (moderators and up, or a custom role that may pin). */
  moderates: (member: { role: Role }) => boolean;
  toMembers: (community: string, event: unknown) => void;
  log: (community: string, by: string, action: string, target: string, detail: string) => void;
  limitUploads: (key: string) => void;
  limitDownloads: (key: string) => void;
  limitVotes?: (key: string) => void;
  /** The panel's limits of community chats (chatMediaLimits.ts), and the communities' own lower ones. */
  chatLimits?: () => ChatMediaLimits;
  overrides?: OverrideStore;
  /** Whether `me` may take down `author`'s things (above them with 'deleteMessage'); `author` empty: whether they may at all. */
  mayDelete?: (community: string, me: string, author: string) => boolean;
  /** Whether `me` sets the community's own limits (its admins). */
  manages?: (community: string, me: string) => boolean;
  /** A message's picture went: the message as it is now, to those who read the channel. */
  changed?: (community: string, mid: number) => void;
}

const MID = '(\\d{1,15})';
const ID = '([\\w-]{1,32})';

export function createCommunityMedia(ctx: MediaContext) {
  const { fail } = ctx;
  const L = withDefaults(COMMUNITY_MEDIA_LIMITS, ctx.limits);
  const store = new CommunityMediaStore(ctx.sql);
  mkdirSync(ctx.dir, { recursive: true });
  const fileOf = (id: string) => path.join(ctx.dir, `${id}.jpg`);
  const route = (p: string) => new RegExp(`^/v1/communities/${ID}/channels/${ID}${p}$`);

  /** Uploads of an account read at once, counted with its other kinds of uploads (uploadSlots.ts). */
  const slot = ctx.uploadSlot ?? uploadSlots(2, fail);
  /** Bytes being written now, by community: counted with its store, so uploads at once cannot overfill it together. */
  const writing = new Map<string, number>();

  async function readBody(req: http.IncomingMessage, limit?: number): Promise<Buffer> {
    const max = Math.min(L.imageBytes, limit ?? Infinity);
    if (Number(req.headers['content-length']) > max) {
      req.resume();
      fail(413, 'too_large');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= max) chunks.push(chunk);
    }
    if (size > max) fail(413, 'too_large');
    return Buffer.concat(chunks);
  }

  /** A poll as the members get it (`mine`: the reader's own votes). */
  function pollViewOf(p: NonNullable<ReturnType<CommunityMediaStore['poll']>>, { votes, voters }: ReturnType<CommunityMediaStore['counts']>, mine?: number[]): PollView {
    const closed = !!p.closedAt || (!!p.endsAt && p.endsAt <= Date.now());
    return {
      question: p.question, options: p.options.map((text, i) => ({ text, votes: votes.get(i) ?? 0 })), multiple: !!p.multiple, voters,
      ...(p.endsAt ? { endsAt: p.endsAt } : {}), ...(closed ? { closed: true as const } : {}), ...(p.closedAt ? { closedAt: p.closedAt } : {}),
      ...(mine ? { mine } : {}),
    };
  }

  function pollView(mid: number, me?: string): PollView | undefined {
    const p = store.poll(mid);
    return p && pollViewOf(p, store.counts(mid), me ? store.votesOf(mid, me) : undefined);
  }

  const imageView = (r: ImageRow): ImageView => ({
    id: r.id, w: r.width, h: r.height, size: r.size, ...(r.gone ? { expired: true as const } : {}), ...(r.removedAt ? { removed: true as const } : {}),
  });

  /** A community's limits now: the panel's (`L` may be lower: tests), lowered by its own. */
  function chatLimits(community: string): ChatMediaLimits | undefined {
    const global = ctx.chatLimits?.();
    if (!global) return undefined;
    const g = { ...global, maxBytes: Math.min(global.maxBytes, L.imageBytes), days: Math.min(global.days, L.imageDays) };
    return effective(g, ctx.overrides?.get(`c:${community}`) ?? {});
  }

  /** What a member sees of the limits: the limits; the use for its moderators; its own ones for its admins. */
  function limitsView(community: string, me: string): LimitsView | undefined {
    const global = ctx.chatLimits?.();
    if (!global) return undefined;
    const g = { ...global, maxBytes: Math.min(global.maxBytes, L.imageBytes), days: Math.min(global.days, L.imageDays) };
    const own = ctx.overrides?.get(`c:${community}`) ?? {};
    return {
      limits: effective(g, own),
      ...(ctx.mayDelete?.(community, me, '') ? { usage: store.usage(community) } : {}),
      ...(ctx.manages?.(community, me) ? { global: g, own } : {}),
    };
  }

  /** Takes these messages' pictures down in a channel: one's own, and others' for those above them; logged when not one's own. */
  function removeImages(community: string, channel: string, me: string, mids: number[]) {
    const removed: number[] = [];
    const refused: number[] = [];
    for (const mid of mids) {
      const r = store.imageOf(mid);
      const m = r && ctx.message(community, mid);
      if (!r || !m || m.deleted || r.channel !== channel || r.community !== community || r.gone) continue;
      if (r.owner !== me && !ctx.mayDelete?.(community, me, r.owner)) {
        refused.push(mid);
        continue;
      }
      store.markRemoved(r.id, me);
      rmSync(fileOf(r.id), { force: true });
      if (r.owner !== me) ctx.log(community, me, 'image_delete', r.owner, `#${mid}`);
      ctx.changed?.(community, mid);
      removed.push(mid);
    }
    return { removed, refused };
  }

  /** Message ids from a request: the panel's selection. */
  function messageIds(raw: unknown): number[] {
    if (!Array.isArray(raw) || !raw.length || raw.length > 100 || raw.some((n) => !Number.isSafeInteger(n) || n <= 0)) fail(400, 'bad_request');
    return [...new Set(raw as number[])];
  }

  /** The poll after a change, to everyone connected (without anyone's own votes). */
  function pushPoll(community: string, channel: string, mid: number, by: string) {
    const poll = pollView(mid);
    if (poll) ctx.toMembers(community, { type: 'community-poll', community, channel, message: mid, poll, user: by });
  }

  /** A poll message of that channel, still there; 404 otherwise. */
  function pollMessage(community: string, channel: string, mid: number, me: string) {
    const m = ctx.message(community, mid, me);
    const p = store.poll(mid);
    if (!m || m.deleted || m.channel !== channel || !p) return fail(404, 'not_found');
    return { m, p };
  }

  const routes: [string, RegExp, Handler][] = [
    // a picture for the next message in this channel: a JPEG (the launcher makes it) as the raw body
    ['POST', route('/images'), async (req, [community, channel]) => {
      const me = ctx.authed(req);
      const chat = chatLimits(community);
      try {
        ctx.writer(community, channel, me);
        ctx.limitUploads(`cimage:${me}`);
        if (store.sentSince(me, Date.now() - 86_400_000) >= L.imagesPerDay) fail(429, 'image_quota');
        // the community's own store and the pictures one member sends it a day
        if (chat && store.sentTo(community, me, Date.now() - 86_400_000) >= chat.perMemberDay) fail(429, 'chat_media_daily');
        if (chat && store.usage(community).count >= chat.quotaCount) fail(409, 'chat_media_full');
      } catch (err) {
        req.resume();
        throw err;
      }
      const clean = cleanJpeg(await slot(me, req, () => readBody(req, chat?.maxBytes)), L.imageSide);
      if (!clean) fail(400, 'not_an_image');
      const size = clean!.jpeg.length;
      if (chat && store.usage(community).bytes + (writing.get(community) ?? 0) + size > chat.quotaBytes) fail(409, 'chat_media_full');
      const id = randomBytes(16).toString('base64url');
      writing.set(community, (writing.get(community) ?? 0) + size);
      try {
        // written aside and moved in, so a half-written file is never served
        await writeFile(`${fileOf(id)}.part`, clean!.jpeg);
        await rename(`${fileOf(id)}.part`, fileOf(id));
        store.addImage({ id, community, channel, owner: me, size, width: clean!.width, height: clean!.height, createdAt: Date.now() });
      } finally {
        const left = (writing.get(community) ?? 0) - size;
        if (left) writing.set(community, left);
        else writing.delete(community);
      }
      return { id, w: clean!.width, h: clean!.height, size: clean!.jpeg.length };
    }],
    // a vote: `options` the chosen ones' numbers (one at most unless the poll allows several; none takes it back)
    ['POST', route(`/messages/${MID}/vote`), async (req, [community, channel, raw]) => {
      const me = ctx.authed(req);
      // the body first: a member muted or taken out while it came in gets no vote in
      const { options } = await ctx.body(req);
      const member = ctx.reader(community, channel, me);
      const { p } = pollMessage(community, channel, Number(raw), me);
      if (member.mutedUntil > Date.now()) fail(403, 'community_muted');
      if (p.closedAt || (p.endsAt && p.endsAt <= Date.now())) fail(409, 'poll_closed');
      if (!Array.isArray(options) || options.some((o) => !Number.isInteger(o) || o < 0 || o >= p.options.length) || new Set(options).size !== options.length
        || (!p.multiple && options.length > 1)) fail(400, 'bad_vote');
      ctx.limitVotes?.(me);
      store.vote(p.messageId, me, [...(options as number[])].sort((a, b) => a - b));
      pushPoll(community, channel, p.messageId, me);
      return { message: ctx.message(community, p.messageId, me) };
    }],
    // the Multimedia panel of a channel: its pictures newest first (`before` a message id), the community's limits and use
    ['GET', route('/media'), (req, [community, channel], url) => {
      const me = ctx.authed(req);
      ctx.reader(community, channel, me);
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 40));
      const rows = store.channelImages(channel, before, limit);
      // the page's messages at once (their authors, reactions and pictures in a few queries)
      const views = new Map(ctx.messages(community, rows.map((r) => r.messageId!), me).map((m) => [m.id, m as typeof m & { at?: number; author?: unknown }]));
      const media = rows.map((r) => {
        const m = views.get(r.messageId!);
        return m && { id: r.messageId!, from: r.owner, at: m.at ?? r.createdAt, author: m.author, image: { id: r.id, w: r.width, h: r.height, size: r.size } };
      }).filter(Boolean);
      return { media, more: rows.length === limit, ...(ctx.mayDelete?.(community, me, '') ? { moderator: true } : {}), ...(limitsView(community, me) ?? {}) };
    }],
    // one picture taken down, its message kept
    ['DELETE', route(`/messages/${MID}/image`), (req, [community, channel, raw]) => {
      const me = ctx.authed(req);
      ctx.reader(community, channel, me);
      const res = removeImages(community, channel, me, [Number(raw)]);
      if (!res.removed.length) fail(res.refused.length ? 403 : 404, res.refused.length ? 'not_allowed' : 'not_found');
      return res;
    }],
    // several at once (the panel's selection); what may not be taken down is in `refused`
    ['POST', route('/media/delete'), async (req, [community, channel]) => {
      const me = ctx.authed(req);
      ctx.reader(community, channel, me);
      return removeImages(community, channel, me, messageIds((await ctx.body(req)).messages));
    }],
    // the community's own lower limits, by its admins (nothing set: the panel's)
    ['POST', new RegExp(`^/v1/communities/${ID}/media/limits$`), async (req, [community]) => {
      const me = ctx.authed(req);
      // the body first: a role taken away while it came in must not still count
      const raw = await ctx.body(req);
      const global = ctx.chatLimits?.();
      if (!global || !ctx.overrides || !ctx.manages?.(community, me)) fail(403, 'not_allowed');
      const g = { ...global!, maxBytes: Math.min(global!.maxBytes, L.imageBytes), days: Math.min(global!.days, L.imageDays) };
      const own = cleanOverrides(raw, g);
      if (own === 'bad_limits') fail(400, 'bad_limits');
      ctx.overrides!.set(`c:${community}`, own as Exclude<typeof own, 'bad_limits'>, me);
      ctx.log(community, me, 'media_limits', '', Object.entries(own).map(([k, v]) => `${k}=${v}`).join(', '));
      return limitsView(community, me);
    }],
    // closed before its end: by its author, or a moderator and up
    ['POST', route(`/messages/${MID}/poll/close`), (req, [community, channel, raw]) => {
      const me = ctx.authed(req);
      const member = ctx.reader(community, channel, me);
      const { m, p } = pollMessage(community, channel, Number(raw), me);
      if (m.from !== me && !ctx.moderates(member)) fail(403, 'not_allowed');
      if (p.closedAt || (p.endsAt && p.endsAt <= Date.now())) fail(409, 'poll_closed');
      store.closePoll(p.messageId, me);
      if (m.from !== me) ctx.log(community, me, 'poll_close', m.from, `#${p.messageId}`);
      pushPoll(community, channel, p.messageId, me);
      return { message: ctx.message(community, p.messageId, me) };
    }],
  ];

  /**
   * A new message's picture or poll, checked before it is written: the text it carries for older
   * launchers, and what to do once it has its id. Undefined for a plain text message.
   */
  function prepare(raw: Record<string, unknown>, community: string, channel: string, me: string): { text: string; attach: (mid: number) => void } | undefined {
    const hasImage = raw.image !== undefined && raw.image !== null;
    const hasPoll = raw.poll !== undefined && raw.poll !== null;
    if (!hasImage && !hasPoll) return undefined;
    if (hasImage && hasPoll) fail(400, 'bad_request');
    if (hasImage) {
      const id = raw.image;
      const r = typeof id === 'string' && IMAGE_ID.test(id) ? store.image(id) : undefined;
      if (!r || r.owner !== me || r.community !== community || r.channel !== channel || r.messageId !== null || r.gone) fail(400, 'bad_image');
      const caption = typeof raw.text === 'string' ? raw.text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 200) : '';
      return { text: caption || pictureFallback(raw.lang), attach: (mid) => store.attachImage(r!.id, mid) };
    }
    const poll = cleanPoll(raw.poll, Date.now(), L.pollDays);
    if (typeof poll === 'string') fail(400, poll);
    const draft = poll as PollDraft;
    return { text: pollFallback(draft, raw.lang), attach: (mid) => store.addPoll(mid, community, channel, draft) };
  }

  /** What a page of messages carries besides their text (not asked for deleted ones), in a few queries for the whole page. */
  function extrasOf(mids: number[], me?: string): Map<number, { image?: ImageView; poll?: PollView }> {
    const out = new Map<number, { image?: ImageView; poll?: PollView }>();
    for (const r of store.imagesOf(mids)) if (!out.has(r.messageId!)) out.set(r.messageId!, { image: imageView(r) });
    const polls = store.pollsOf(mids.filter((mid) => !out.has(mid)));
    const ids = polls.map((p) => p.messageId);
    const counts = store.countsOf(ids);
    const mine = me ? store.votesIn(ids, me) : undefined;
    for (const p of polls) out.set(p.messageId, { poll: pollViewOf(p, counts.get(p.messageId) ?? { votes: new Map(), voters: 0 }, mine && (mine.get(p.messageId) ?? [])) });
    return out;
  }

  /** What a message carries besides its text (none for a deleted one). */
  const extras = (mid: number, me?: string) => extrasOf([mid], me).get(mid) ?? {};

  /** Whether a message is a picture or a poll (those are not edited). */
  const special = (mid: number) => !!store.imageOf(mid) || !!store.poll(mid);

  /** A deleted message's picture (file and all) and poll go with it (a small file: removed at once, so it is gone when the answer comes). */
  function remove(mid: number) {
    const img = store.imageOf(mid);
    if (img) {
      store.deleteImage(img.id);
      rmSync(fileOf(img.id), { force: true });
    }
    store.removePoll(mid);
  }

  /**
   * Pictures whose message went with its author's account or a deleted channel: their files go and
   * they no longer count in the community's store (at once, so they are not served a moment longer).
   */
  function dropDetached() {
    for (const id of store.detached()) {
      rmSync(fileOf(id), { force: true });
      store.markGone(id);
    }
  }

  /** A community deleted: its pictures' files go (the rows go with the community). */
  function removeCommunity(community: string) {
    for (const id of store.imagesOfCommunity(community)) rmSync(fileOf(id), { force: true });
    ctx.overrides?.remove(`c:${community}`);
  }

  /** GET /v1/communities/<id>/images/<image>: the JPEG, to members who may read its channel. True when the request was this. */
  async function serve(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    const m = /^\/v1\/communities\/([\w-]{1,32})\/images\/([\w-]{1,64})$/.exec(url.pathname);
    if (req.method !== 'GET' || !m) return false;
    const answer = (status: number, error: string) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error }));
      return true;
    };
    try {
      const me = ctx.authed(req);
      ctx.limitDownloads(`cimage:${me}`);
      const r = IMAGE_ID.test(m[2]) ? store.image(m[2]) : undefined;
      if (!r || r.community !== m[1] || r.gone) return answer(404, 'not_found');
      // a member who may read that channel (an upload not sent yet: only its owner)
      ctx.reader(r.community, r.channel, me);
      if (r.messageId === null && r.owner !== me) return answer(404, 'not_found');
      const size = await stat(fileOf(r.id)).then((s) => s.size, () => undefined);
      if (size === undefined) return answer(404, 'not_found');
      res.writeHead(200, {
        'Content-Type': 'image/jpeg', 'Content-Length': size, 'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Content-Disposition': 'inline',
      });
      // closes the file too when the player goes halfway (.pipe leaves it open)
      pipeline(createReadStream(fileOf(r.id)), res, () => undefined);
      return true;
    } catch (err) {
      const e = err as { status?: number; code?: string };
      return answer(e.status ?? 500, e.code ?? 'server_error');
    }
  }

  /** Pictures past their time (the message stays, saying so), uploads no message took, and files nobody needs. */
  async function cleanup(now = Date.now()) {
    dropDetached();
    const orphans = store.stale(now);
    // each community by its own keeping time (only those with a picture older than a day are looked at)
    for (const community of store.communitiesWithOld(now - 86_400_000)) {
      const days = chatLimits(community)?.days ?? L.imageDays;
      for (const r of store.oldIn(community, now - days * 86_400_000)) {
        await rm(fileOf(r.id), { force: true });
        store.markGone(r.id);
      }
    }
    for (const id of orphans) {
      await rm(fileOf(id), { force: true });
      store.deleteImage(id);
    }
    // files of a community that went away, or left by a crash between the file and its row
    const kept = store.imageIds();
    for (const f of await readdir(ctx.dir).catch(() => [] as string[])) {
      const id = /^([\w-]{22})\.jpg$/.exec(f)?.[1];
      if (id && !kept.has(id) && (await stat(path.join(ctx.dir, f)).then((s) => now - s.mtimeMs > ORPHAN_MS, () => false))) await rm(path.join(ctx.dir, f), { force: true });
    }
  }

  return {
    routes, prepare, extras, extrasOf, special, remove, removeCommunity, dropDetached, serve, cleanup, store, limits: L,
  };
}
