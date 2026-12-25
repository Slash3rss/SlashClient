import { locale, t } from '../shared/i18n';
import { el, icon } from './dialog';
import { looksLikeGif } from '../shared/gifMessage';

/**
 * Editing and deleting chat messages in the Friends view (server 0.9.23+), shared by direct and
 * group chats: who may do what (the server checks it again), the small menu by a bubble, the
 * "(edited)" label and the tombstone of a deleted message.
 *
 * The server says how long a message may be edited (`editWindowMs` with the history) and, in a
 * group, whose messages this player may delete (`moderator`); an older server says neither, and
 * then nothing here is offered.
 */

export interface ChatLine {
  id: number; from: string; at: number; text: string;
  editedAt?: number; deleted?: boolean; unreadable?: boolean;
  invite?: unknown; waypoint?: unknown; image?: unknown; event?: unknown;
  /** The picture was taken down or ran out (server 0.9.36+): the message stays, not editable. */
  imageRemoved?: unknown;
}
/** Whose messages a group member may delete besides their own: everyone's, or plain members' (a clan officer). */
export type Moderator = 'all' | 'members';

/** Text only, one's own, not taken back, and still within the window. */
export function canEdit(m: ChatLine, me: string | undefined, windowMs: number | undefined, now = Date.now()): boolean {
  return !!me && !!windowMs && m.from === me && !m.deleted && !m.unreadable && !m.invite && !m.waypoint && !m.image && !m.imageRemoved && !m.event && !looksLikeGif(m.text) && now - m.at < windowMs;
}

/** One's own any time; in a group also others' for its moderators (an officer: not the owner's or other officers'). */
export function canDelete(m: ChatLine, me: string | undefined, windowMs: number | undefined, moderator?: Moderator, authorRole?: string): boolean {
  // an older server (no window given) cannot delete either
  if (!me || !windowMs || m.deleted || m.event) return false;
  if (m.from === me) return true;
  return moderator === 'all' || (moderator === 'members' && (authorRole === undefined || authorRole === 'member'));
}

/** The list with one message replaced by its new version (edited or deleted); unknown ones are left out. */
export function replaceMessage<T extends ChatLine>(list: T[], next: T): T[] {
  return list.map((m) => {
    if (m.id !== next.id) return m;
    // the server's edit does not repeat the picture's key; a deleted message has none any more
    return { ...next, ...(!next.deleted && m.image && !next.image && !next.imageRemoved ? { image: m.image } : {}) };
  });
}

/**
 * The newest page of a chat (asked for again after a break) put together with what was loaded before and
 * what came live meanwhile. `joined`: the page reaches the older messages. When too much came meanwhile it
 * does not, and those are dropped (scrolling up loads them again) rather than shown with a hole after them.
 */
export function mergeNewest<T extends { id: number }>(old: { messages: T[]; more: boolean } | undefined, page: T[], size: number): { messages: T[]; more: boolean; joined: boolean } {
  const have = old?.messages ?? [];
  const first = page[0]?.id ?? 0;
  const last = page[page.length - 1]?.id ?? 0;
  /** Not a full page: the whole conversation. */
  const whole = page.length < size;
  const joined = whole ? have.length > 0 : have.some((m) => m.id === first);
  return {
    messages: [...(joined && !whole ? have.filter((m) => m.id < first) : []), ...page, ...have.filter((m) => m.id > last)],
    more: !whole && (!joined || old!.more),
    joined,
  };
}

/** How many messages a chat keeps while nobody reads its older ones (scrolling up loads those again). */
const KEPT_MESSAGES = 500;

/** A message that just came, into a chat that is loaded here; `atNewest`: the player is not reading the older ones, so a long chat lets go of them. */
export function addLive<T extends { id: number }>(chat: { messages: T[]; more: boolean; loading: boolean } | undefined, m: T, atNewest: boolean): void {
  if (!chat) return;
  if (!chat.messages.some((x) => x.id === m.id)) chat.messages.push(m);
  // (not while an older page is on its way: it goes right before the oldest message here)
  if (!atNewest || chat.loading || chat.messages.length <= KEPT_MESSAGES) return;
  chat.messages = chat.messages.slice(-KEPT_MESSAGES);
  chat.more = true;
}

/** Whether a chat's messages are here to be seen: not one still loading its first page, or that failed to. */
export const isLoaded = (chat: { messages: unknown[]; loading: boolean } | undefined) => !!chat && (!chat.loading || chat.messages.length > 0);

/** Whether the player is at the chat's newest messages. */
export const atNewest = (box: HTMLElement) => box.scrollHeight - box.scrollTop - box.clientHeight < 80;

/** Draws a chat again where the player was in it: still at the newest messages, or on the same older ones if they are there. */
export function redrawInPlace(box: HTMLElement, joined: boolean, draw: () => void): void {
  const { scrollTop } = box;
  const newest = atNewest(box);
  draw();
  box.scrollTop = newest || !joined ? box.scrollHeight : scrollTop;
}

/** The open chat with a message that just came, scrolled to it when the player was at the newest ones or wrote it. */
export function drawLive(box: HTMLElement, mine: boolean, draw: () => void): void {
  // under a pressed mouse button the click would miss what is drawn anew: once it is let go
  if (box.matches(':active')) return void requestAnimationFrame(() => drawLive(box, mine, draw));
  const newest = mine || atNewest(box);
  draw();
  if (newest) box.scrollTop = box.scrollHeight;
}

/** Seconds to wait from a "slow_down:5" code (the launcher's main process puts them there), or undefined. */
export function slowDownSeconds(code: string): number | undefined {
  const m = /^slow_down(?::(\d+))?$/.exec(code);
  return m ? Math.max(1, Number(m[1] ?? 5)) : undefined;
}

/** "Zwolnij trochę — możesz pisać za 5 s." */
export const slowDownText = (seconds: number) => t('Zwolnij trochę — możesz pisać za {0} s.', seconds);

/** The muted line in place of a deleted message. */
export function tombstone(): HTMLElement {
  return el('div', { className: 'fr-bubble deleted' }, icon('fa-ban'), el('span', { textContent: t('Wiadomość usunięta') }));
}

/** "(edytowano)" after the text, with when in the tooltip. */
export function editedLabel(editedAt: number): HTMLElement {
  return el('span', { className: 'fr-edited', textContent: t('(edytowano)'), title: t('Edytowano {0}', new Date(editedAt).toLocaleString(locale())) });
}

export interface MenuItem { label: string; icon: string; danger?: boolean; hint?: string; run: () => void }

/** The latest fitting of each chat head, run again when the head changes size (a resized window). */
const headFits = new WeakMap<HTMLElement, () => void>();

/**
 * A chat head's buttons in the width there is: the least important (the last ones) fold into the "more"
 * menu one by one until the name has room (a narrow window, a long list of buttons). The "more" button
 * shows only while something is folded, unless it has entries of its own (`keepMore`).
 */
export function fitChatHead(head: HTMLElement, names: HTMLElement, btns: HTMLButtonElement[], more: HTMLButtonElement, keepMore = false) {
  const fit = () => {
    for (const b of btns) b.classList.remove('fr-folded');
    more.classList.toggle('hidden', !keepMore);
    const tight = () => names.clientWidth < 110 || head.scrollWidth > head.clientWidth + 1;
    if (!head.isConnected || !names.isConnected || !tight()) return;
    more.classList.remove('hidden');
    for (let i = btns.length - 1; i >= 0 && tight(); i--) btns[i].classList.add('fr-folded');
  };
  headFits.set(head, fit);
  fit();
}

export const refitChatHead = (head: HTMLElement) => headFits.get(head)?.();

/** The "more" menu's entries for a head's folded buttons: their tooltips, icons and clicks. */
export function foldedItems(btns: HTMLButtonElement[]): MenuItem[] {
  return btns.filter((b) => b.classList.contains('fr-folded')).map((b) => {
    const count = b.querySelector('.fr-btn-count')?.textContent;
    return {
      label: count ? `${b.title} (${count})` : b.title,
      icon: [...(b.querySelector('i')?.classList ?? [])].find((c) => c.startsWith('fa-') && !['fa-solid', 'fa-regular', 'fa-brands'].includes(c)) ?? 'fa-ellipsis',
      danger: b.classList.contains('danger'),
      run: () => b.click(),
    };
  });
}

/**
 * The small "…" button by a bubble (shown on hover) and its menu; nothing when there is nothing to do.
 * The bubble and the button share a row, the button towards the middle of the chat.
 */
export function withMenu(bubble: HTMLElement, items: MenuItem[]): HTMLElement {
  if (!items.length) return bubble;
  const btn = el('button', { type: 'button', className: 'icon-btn fr-msg-menu', title: t('Więcej') }, icon('fa-ellipsis'));
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openMenu(btn, items);
  });
  return el('div', { className: 'fr-line' }, bubble, btn);
}

let openOne: (() => void) | undefined;

export function openMenu(anchor: HTMLElement, items: MenuItem[]) {
  openOne?.();
  const menu = el('div', { className: 'fr-menu glass-panel', role: 'menu' });
  for (const item of items) {
    const b = el('button', { type: 'button', className: `fr-menu-item${item.danger ? ' danger' : ''}`, role: 'menuitem' }, icon(item.icon), el('span', { textContent: item.label }));
    if (item.hint) b.append(el('small', { className: 'muted', textContent: item.hint }));
    b.addEventListener('click', () => {
      close();
      item.run();
    });
    menu.append(b);
  }
  const close = () => {
    menu.remove();
    removeEventListener('mousedown', outside, true);
    removeEventListener('keydown', onKey, true);
    if (openOne === close) openOne = undefined;
  };
  const outside = (e: MouseEvent) => !menu.contains(e.target as Node) && close();
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  document.body.append(menu);
  // by the button, kept inside the window
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  menu.style.top = `${r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  addEventListener('mousedown', outside, true);
  addEventListener('keydown', onKey, true);
  openOne = close;
  (menu.querySelector('button') as HTMLButtonElement | null)?.focus();
}

/** Minutes left to edit, for the menu ("jeszcze 12 min"). */
export function editHint(m: ChatLine, windowMs: number, now = Date.now()): string {
  return t('jeszcze {0} min', Math.max(1, Math.ceil((windowMs - (now - m.at)) / 60_000)));
}
