import { locale, t } from '../shared/i18n';
import { logoFromFile, logoUrl, stageLogo } from './clanLogo';
import { confirmDialog, control, el, icon, modalWindow } from './dialog';
import { addLive, atNewest, canDelete, canEdit, drawLive, editHint, editedLabel, fitChatHead, foldedItems, isLoaded, mergeNewest, openMenu, redrawInPlace, replaceMessage, tombstone, withMenu, type MenuItem, type Moderator } from './chatEdits';
import { disabledText, featureMissing, featureOn } from './features';
import { openMediaPanel, removedCard, revealMessage } from './chatMediaPanel';
import { groupSource } from './chatMediaSources';
import { gifCard } from './gifs';
import { gifFallback, parseGifText } from '../shared/gifMessage';
import { showContextMenu, type MenuItem as ContextItem } from './contextMenu';

/**
 * Group chats and clans in the Friends view. Groups are conversations with several friends
 * (encrypted by the main process like direct messages); a clan is a group of players with a tag
 * shown next to their nick, and its own chat (one of the groups). This module adds their rows to
 * the friends list, draws an open group's conversation into the chat panel, and has the windows
 * for making a group or a clan and managing a clan.
 */

interface Person { id: string; handle: string; name: string; avatar: string }
export interface GroupEvent { kind: 'created' | 'added' | 'removed' | 'left' | 'renamed' | 'joined' | 'promoted' | 'demoted' | 'owner' | 'heir' | 'logo'; by: string; users?: string[]; name?: string; removed?: boolean }
/** A picture in a message, as the main process opened it (no key here: the page gets it by id). */
export interface GroupImage { id: string; w?: number; h?: number; size?: number; unreadable?: boolean }
/** `editedAt`, `deleted`: changed by the author, or taken back by them or a moderator (server 0.9.23+). */
export interface GroupMessage { id: number; group: string; from: string; text: string; at: number; event?: GroupEvent; encrypted?: boolean; unreadable?: boolean; image?: GroupImage; editedAt?: number; deleted?: boolean; imageRemoved?: { at: number; expired?: boolean; by?: string } }
export interface Group {
  id: string; name: string; owner: string; createdAt: number; clan?: { id: string; tag: string; logo?: number };
  members: (Person & { joinedAt: number })[]; unread: number; lastMessageAt: number;
}
export type ClanRole = 'owner' | 'officer' | 'member';
export interface ClanMember extends Person { role: ClanRole; joinedAt: number; status: string; online: boolean }
export interface Clan {
  id: string; tag: string; name: string; createdAt: number; chat: string; role: ClanRole;
  /** the logo's version, when the clan has one */
  logo?: number;
  /** whether I hide the tag by my nick; servers before 0.9.43 do not send it (and have no such option) */
  tagHidden?: boolean;
  members: ClanMember[]; invites?: (Person & { at: number })[];
}
export interface ClanInvite { clan: { id: string; tag: string; name: string; members: number; logo?: number }; by: Person; at: number }

export const GROUP_SIZE = 16;
const MAX_MESSAGE = 2000;
const PAGE = 50;

/** The line a group event shows in the chat. */
export function eventText(e: GroupEvent): string {
  const users = (e.users ?? []).join(', ');
  switch (e.kind) {
    case 'created': return t('{0} tworzy grupę „{1}”', e.by, e.name ?? '');
    case 'added': return t('{0} dodaje: {1}', e.by, users);
    case 'removed': return t('{0} usuwa: {1}', e.by, users);
    case 'left': return t('{0} opuszcza grupę', e.by);
    case 'joined': return t('{0} dołącza do klanu', e.by);
    case 'renamed': return t('{0} zmienia nazwę na „{1}”', e.by, e.name ?? '');
    case 'promoted': return t('{0} awansuje {1} na oficera', e.by, users);
    case 'demoted': return t('{0} degraduje {1} do członka', e.by, users);
    case 'owner': return t('{0} przekazuje klan: {1} jest teraz założycielem', e.by, users);
    case 'heir': return t('{0} zostaje założycielem klanu', e.by);
    case 'logo': return e.removed ? t('{0} usuwa logo klanu', e.by) : t('{0} zmienia logo klanu', e.by);
    default: return e.by;
  }
}

/** Who may do what in a clan (the server checks it again): the same rules as clans.ts. */
export function clanMay(role: ClanRole | undefined, action: 'invite' | 'kick' | 'setRole' | 'rename' | 'delete' | 'transfer' | 'logo', target?: ClanRole): boolean {
  if (!role) return false;
  if (action === 'invite') return role !== 'member';
  if (action === 'kick') return target !== undefined && target !== 'owner' && (role === 'owner' || (role === 'officer' && target === 'member'));
  if (action === 'setRole' || action === 'transfer') return role === 'owner' && target !== undefined && target !== 'owner';
  return role === 'owner';
}

/** A tag as the server takes it: 2–5 letters or digits. */
export const validTag = (tag: string) => /^[A-Za-z0-9]{2,5}$/.test(tag);

/** The groups list after a new message: that group goes to the top, unread grows unless it is open (or ours). */
export function applyGroupMessage(groups: Group[], m: GroupMessage, me: string | undefined, open: string | undefined): Group[] {
  const g = groups.find((x) => x.id === m.group);
  if (!g) return groups;
  const next = { ...g, lastMessageAt: m.at, unread: m.from === me || m.group === open || m.event ? g.unread : g.unread + 1 };
  return [next, ...groups.filter((x) => x.id !== m.group)];
}

export const roleText = (r: ClanRole) => ({ owner: t('Założyciel'), officer: t('Oficer'), member: t('Członek') })[r];

interface Deps {
  api: {
    socialApi: (method: string, path: string, body?: unknown) => Promise<any>; socialSendGroupImage?: (groupId: string, pasted?: Uint8Array) => Promise<any>; notify?: (title: string, body: string, target?: unknown) => Promise<unknown>;
    /** The Multimedia panel's pictures (decrypted in the main process). */
    socialImage?: (id: string) => Promise<string>; socialImageThumb?: (id: string) => Promise<string>; on?: (channel: string, fn: (payload: any) => void) => () => void;
    /** A clan's logo (clanLogo.ts): the owner's new one, and one to show (a data: address). */
    socialSetClanLogo?: (png: Uint8Array) => Promise<any>; socialClanLogo?: (id: string, version: number) => Promise<string>;
  };
  /** A picture's card, the same as in direct messages. */
  imageCard: (image: GroupImage, mine: boolean) => HTMLElement;
  toast: (message: string, isError?: boolean) => void;
  errorText: (err: unknown) => string;
  me: () => string | undefined;
  friends: () => { id: string; name: string; online: boolean }[];
  /** The avatar the friends list draws. */
  avatar: (p: Person, presence?: { status: string }) => HTMLElement;
  /** The friends list and the chat panel should be drawn again. */
  changed: () => void;
  /** The list only, after what the server sent (once for many at a time). */
  changedSoon: () => void;
  /** A group was opened: the friends list lets go of its conversation. */
  opened: () => void;
  /** Whether the Friends view is in front (new messages are read at once). */
  visible: () => boolean;
  /** Edit one's message in the Friends view's composer (it calls saveEdit with the new text). */
  edit?: (m: GroupMessage) => void;
  /** The message being edited was deleted meanwhile. */
  editGone?: () => void;
  /** The line above a chat with messages this launcher cannot read yet (chatKeys.ts). */
  historyNotice?: (unreadable: boolean) => HTMLElement | null;
}

export function createGroups(deps: Deps) {
  const { api } = deps;
  let groups: Group[] = [];
  let clan: Clan | null = null;
  let invites: ClanInvite[] = [];
  let open: string | undefined;
  /** `editWindowMs`, `moderator`: from the server with the history (an older one says neither: no editing or deleting). */
  const chats = new Map<string, { messages: GroupMessage[]; more: boolean; loading: boolean; editWindowMs?: number; moderator?: Moderator }>();
  let parts: { head: HTMLElement; messages: HTMLElement; typing: HTMLElement } | undefined;

  const group = (id: string | undefined) => groups.find((g) => g.id === id);

  async function refresh() {
    // an older server has neither, or they are switched off: nothing to show; any other failure leaves what is here
    try {
      groups = (await api.socialApi('GET', '/v1/groups')).groups ?? [];
    } catch (err) {
      if (featureMissing(err)) groups = [];
    }
    try {
      const mine = await api.socialApi('GET', '/v1/clans/mine');
      clan = mine.clan ?? null;
      invites = mine.invites ?? [];
    } catch (err) {
      if (featureMissing(err)) {
        clan = null;
        invites = [];
      }
    }
    if (open && !group(open)) open = undefined;
    deps.changed();
  }

  async function act<T>(fn: () => Promise<T>, done?: string): Promise<T | undefined> {
    try {
      const res = await fn();
      if (done) deps.toast(done);
      return res;
    } catch (err) {
      deps.toast(deps.errorText(err), true);
      return undefined;
    }
  }

  /** The clan answer (`{ clan, invites }`) most clan calls return. */
  function takeClan(res: { clan?: Clan | null; invites?: ClanInvite[] } | undefined) {
    if (!res) return;
    clan = res.clan ?? null;
    invites = res.invites ?? [];
    deps.changed();
  }

  // ---------- the rows in the friends list ----------

  /** A clan's square: its logo when it has one (and it is here), else its tag on gold. */
  function clanAvatar(c: { id: string; tag: string; logo?: number }, ready: () => void = deps.changed) {
    const url = c.logo ? logoUrl(api.socialClanLogo, c.id, c.logo, ready) : undefined;
    const box = el('div', { className: `fr-avatar fr-group-avatar clan${url ? ' has-logo' : ''}` });
    box.append(url ? el('img', { src: url, alt: '', className: 'fr-clan-logo' }) : el('span', { className: 'fr-clan-mark', textContent: c.tag }));
    return box;
  }

  function groupAvatar(g: Group) {
    // the clan's own view knows a new logo first (the list follows a moment later)
    if (g.clan) return clanAvatar(clan && clan.chat === g.id ? { id: clan.id, tag: clan.tag, logo: clan.logo } : g.clan);
    return el('div', { className: 'fr-avatar fr-group-avatar' }, icon('fa-users'));
  }

  function groupRow(g: Group) {
    const names = g.members.filter((m) => m.id !== deps.me()).map((m) => m.name);
    const sub = g.clan && clan ? t('{0}/{1} online', clan.members.filter((m) => m.online).length, clan.members.length) : names.join(', ');
    const row = el('button', { type: 'button', className: `fr-row fr-group${g.id === open ? ' selected' : ''}` },
      groupAvatar(g),
      el('div', { className: 'grow fr-names' }, el('b', { textContent: g.clan ? clan?.name ?? g.name : g.name }), el('small', { className: 'muted', textContent: sub })),
      g.unread ? el('span', { className: 'fr-unread', textContent: String(g.unread) }) : '');
    row.addEventListener('click', () => void select(g.id));
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      groupMenu(g, e.clientX, e.clientY);
    });
    return row;
  }

  /** Right-click on a group or the clan in the list: what its chat's head offers, without opening it first. */
  function groupMenu(g: Group, x: number, y: number) {
    const items: (ContextItem | 'line')[] = [{ icon: 'fa-comments', label: t('Otwórz czat'), run: () => void select(g.id) }];
    if (featureOn('chatImages')) items.push({ icon: 'fa-photo-film', label: t('Multimedia'), run: () => openMedia(g) });
    const myClan = g.clan && clan?.chat === g.id ? clan : undefined;
    if (myClan) {
      items.push({ icon: myClan.role === 'owner' ? 'fa-gear' : 'fa-users', label: myClan.role === 'owner' ? t('Zarządzaj klanem') : t('Członkowie klanu'), run: () => openClan() });
      items.push({ icon: 'fa-hashtag', label: t('Kopiuj tag'), run: () => void navigator.clipboard.writeText(myClan.tag).then(() => deps.toast(t('Skopiowano: {0}', `[${myClan.tag}]`))) });
    } else if (!g.clan) {
      items.push({ icon: 'fa-user-plus', label: t('Dodaj znajomych'), run: () => pickFriends(g) });
      items.push({ icon: 'fa-pen', label: t('Zmień nazwę'), run: () => renameGroup(g) });
    }
    items.push('line');
    if (g.unread) items.push({ icon: 'fa-check-double', label: t('Oznacz jako przeczytane'), run: () => markGroupRead(g) });
    // the founder deletes the clan in its window (with everything it takes along); everyone else may leave from here
    if (myClan && myClan.role !== 'owner') items.push({ icon: 'fa-right-from-bracket', label: t('Opuść klan'), run: () => void leaveClan(myClan), danger: true });
    if (!g.clan) items.push({ icon: 'fa-right-from-bracket', label: t('Opuść grupę'), run: () => void leaveGroup(g), danger: true });
    showContextMenu(x, y, items);
  }

  function markGroupRead(g: Group) {
    g.unread = 0;
    deps.changed();
    void api.socialApi('POST', `/v1/groups/${g.id}/read`).catch(() => {});
  }

  async function leaveGroup(g: Group) {
    if (!(await confirmDialog({ title: t('Opuścić grupę „{0}”?', g.name), body: [el('p', { className: 'muted', textContent: t('Nie zobaczysz już nowych wiadomości. Ktoś może Cię dodać ponownie.') })], ok: t('Opuść'), danger: true }))) return;
    if (await act(() => api.socialApi('POST', `/v1/groups/${g.id}/leave`))) {
      if (open === g.id) open = undefined;
      chats.delete(g.id);
      await refresh();
    }
  }

  /** Leaves the clan, or deletes it when one is its founder (the clan window's button); true when done. */
  async function leaveClan(c: Clan): Promise<boolean> {
    const owner = c.role === 'owner';
    const ok = await confirmDialog(owner
      ? { title: t('Usunąć klan [{0}]?', c.tag), body: [el('p', { className: 'muted', textContent: t('Klan i jego czat znikną dla wszystkich członków.') })], ok: t('Usuń klan'), danger: true }
      : { title: t('Opuścić klan [{0}]?', c.tag), body: [], ok: t('Opuść'), danger: true });
    if (!ok) return false;
    const res = await act(() => api.socialApi(owner ? 'DELETE' : 'POST', owner ? '/v1/clans/mine' : '/v1/clans/leave'));
    if (!res) return false;
    takeClan(res);
    if (open === c.chat) open = undefined;
    await refresh();
    return true;
  }

  /** The clan (or the invites to one, or a button to found one) and the groups, for the friends list. */
  function sections(): Node[] {
    const out: Node[] = [];
    // clans or groups switched off in the server's admin panel for a while: only a note there
    const off = (title: string) => [el('div', { className: 'fr-section fr-section-row' }, el('span', { textContent: title })), el('p', { className: 'muted fr-empty', textContent: disabledText() })];
    if (!featureOn('clans')) out.push(...off(t('Klan')));
    else {
      const clanBtn = el('button', { type: 'button', className: 'icon-btn fr-section-btn', title: clan ? t('Zarządzaj klanem') : t('Załóż klan') }, icon(clan ? 'fa-gear' : 'fa-plus'));
      clanBtn.addEventListener('click', () => (clan ? openClan() : createClan()));
      out.push(el('div', { className: 'fr-section fr-section-row' }, el('span', { textContent: t('Klan') }), clanBtn));
      for (const inv of invites) {
        const accept = el('button', { type: 'button', className: 'icon-btn primary', title: t('Dołącz') }, icon('fa-check'));
        const decline = el('button', { type: 'button', className: 'icon-btn', title: t('Odrzuć') }, icon('fa-xmark'));
        accept.addEventListener('click', async () => {
          takeClan(await act(() => api.socialApi('POST', `/v1/clans/${inv.clan.id}/accept`), t('Dołączono do klanu [{0}].', inv.clan.tag)));
          await refresh();
        });
        decline.addEventListener('click', async () => takeClan(await act(() => api.socialApi('POST', `/v1/clans/${inv.clan.id}/decline`))));
        out.push(el('div', { className: 'fr-row' },
          clanAvatar(inv.clan),
          el('div', { className: 'grow fr-names' }, el('b', { textContent: inv.clan.name }), el('small', { className: 'muted', textContent: t('{0} zaprasza do klanu', inv.by.name) })),
          accept, decline));
      }
      const clanChat = clan ? group(clan.chat) : undefined;
      if (clanChat) out.push(groupRow(clanChat));
      else if (!invites.length) out.push(el('p', { className: 'muted fr-empty', textContent: t('Nie jesteś w klanie. Załóż własny albo poczekaj na zaproszenie.') }));
    }
    if (!featureOn('groups')) return [...out, ...off(t('Grupy'))];
    const plain = groups.filter((g) => !g.clan);
    const add = el('button', { type: 'button', className: 'icon-btn fr-section-btn', title: t('Nowa grupa') }, icon('fa-plus'));
    add.addEventListener('click', () => pickFriends());
    out.push(el('div', { className: 'fr-section fr-section-row' }, el('span', { textContent: t('Grupy') }), add));
    if (!plain.length) out.push(el('p', { className: 'muted fr-empty', textContent: t('Rozmowa z kilkoma znajomymi naraz: kliknij +.') }));
    out.push(...plain.map(groupRow));
    return out;
  }

  // ---------- the conversation ----------

  async function select(id: string) {
    // the group that is open already, clicked again: what is being typed stays
    if (open !== id) {
      open = id;
      deps.opened();
      deps.changed();
    }
    if (!chats.has(id)) await loadOlder();
    if (open === id) markRead();
  }

  async function loadOlder() {
    const id = open;
    if (!id) return;
    const chat = chats.get(id) ?? { messages: [], more: true, loading: false };
    chats.set(id, chat);
    if (chat.loading || !chat.more) return;
    chat.loading = true;
    try {
      const before = chat.messages[0]?.id;
      const { messages, editWindowMs, moderator }: { messages: GroupMessage[]; editWindowMs?: number; moderator?: Moderator } = await api.socialApi('GET', `/v1/groups/${id}/messages?limit=${PAGE}${before ? `&before=${before}` : ''}`);
      // a live message may have come in while the first page was on its way
      const known = new Set(chat.messages.map((m) => m.id));
      chat.messages = [...messages.filter((m) => !known.has(m.id)), ...chat.messages];
      chat.editWindowMs = editWindowMs;
      chat.moderator = moderator;
      chat.more = messages.length === PAGE;
      if (id === open && parts) {
        const box = parts.messages;
        const fromBottom = box.scrollHeight - box.scrollTop;
        renderMessages();
        box.scrollTop = before ? box.scrollHeight - fromBottom : box.scrollHeight;
      }
    } catch (err) {
      deps.toast(deps.errorText(err), true);
      // nothing loaded: forget the empty chat so it shows the spinner, not "the start of the conversation", and opening it again retries
      if (!chat.messages.length && chats.get(id) === chat) {
        chats.delete(id);
        if (id === open && parts) renderMessages();
      }
    } finally {
      chat.loading = false;
    }
  }

  /** The newest messages of the open chat again, with the composer and the place in the chat left alone. */
  async function reloadNewest() {
    const id = open;
    if (!id) return;
    try {
      const { messages, editWindowMs, moderator }: { messages: GroupMessage[]; editWindowMs?: number; moderator?: Moderator } = await api.socialApi('GET', `/v1/groups/${id}/messages?limit=${PAGE}`);
      // left meanwhile: loaded afresh when opened again
      if (id !== open) return void chats.delete(id);
      const { joined, ...next } = mergeNewest(chats.get(id), messages, PAGE);
      chats.set(id, { ...next, loading: false, editWindowMs, moderator });
      if (parts) redrawInPlace(parts.messages, joined, renderMessages);
      if (deps.visible()) markRead(true);
    } catch (err) {
      deps.toast(deps.errorText(err), true);
    }
  }

  /** Connected again: the list and the open chat with what came meanwhile; the other chats load again when opened. */
  async function catchUp() {
    for (const id of chats.keys()) if (id !== open) chats.delete(id);
    await refresh();
    await reloadNewest();
  }

  function noLongerUnread(g: Group) {
    if (!g.unread) return;
    g.unread = 0;
    deps.changedSoon();
  }

  /** `fresh`: a message just came into the open chat; it never counted as unread here, but the server has it so. */
  function markRead(fresh = false) {
    const g = group(open);
    if (!g || (!g.unread && !fresh) || !isLoaded(chats.get(g.id))) return;
    noLongerUnread(g);
    void api.socialApi('POST', `/v1/groups/${g.id}/read`).catch(() => {});
  }

  async function send(text: string): Promise<boolean> {
    const id = open;
    if (!id || !text.trim()) return false;
    if (text.length > MAX_MESSAGE) return (deps.toast(t('Wiadomość jest za długa (maks. {0} znaków).', MAX_MESSAGE), true), false);
    const res = await act(() => api.socialApi('POST', `/v1/groups/${id}/messages`, { text }));
    if (res?.message) addMessage(res.message);
    return !!res;
  }

  /** A picture to the open group (pasted, or the main process asks for the file; it encrypts and sends it). */
  async function sendPicture(pasted?: Uint8Array): Promise<void> {
    const id = open;
    if (!id || !api.socialSendGroupImage) return;
    const res = await act(() => api.socialSendGroupImage!(id, pasted));
    if (res?.message) addMessage(res.message);
  }

  function addMessage(m: GroupMessage) {
    const shown = m.group === open && parts;
    addLive(chats.get(m.group), m, !shown || atNewest(shown.messages));
    groups = applyGroupMessage(groups, m, deps.me(), watched());
    if (shown) drawLive(shown.messages, m.from === deps.me(), renderMessages);
  }

  /** The group whose new messages the player sees as they come. */
  const watched = () => (deps.visible() && isLoaded(chats.get(open ?? '')) ? open : undefined);

  // ---------- editing and deleting (server 0.9.23+, chatEdits.ts) ----------

  /** The message being edited in the composer (it is marked in the chat). */
  let editingId: number | undefined;

  /** What the "…" by a message offers: one's own edited for a while and deleted; others' deleted by the group's moderators. */
  function messageMenu(g: Group, m: GroupMessage, chat: { editWindowMs?: number; moderator?: Moderator }): MenuItem[] {
    const me = deps.me();
    const items: MenuItem[] = [];
    if (canEdit(m, me, chat.editWindowMs) && deps.edit) {
      items.push({ label: t('Edytuj'), icon: 'fa-pen', hint: editHint(m, chat.editWindowMs!), run: () => {
        editingId = m.id;
        renderMessages();
        deps.edit!(m);
      } });
    }
    // in our clan's chat an officer may delete plain members' messages (and of those who left)
    const role = g.clan && clan?.chat === g.id ? clan.members.find((x) => x.id === m.from)?.role : undefined;
    // the picture alone, the message kept (server 0.9.36+)
    if (m.image && canDelete(m, me, chat.editWindowMs, chat.moderator, role)) items.push({ label: m.from === me ? t('Usuń zdjęcie') : t('Usuń zdjęcie (moderacja)'), icon: 'fa-image', danger: true, run: () => void removePicture(m) });
    if (canDelete(m, me, chat.editWindowMs, chat.moderator, role)) {
      const theirs = m.from !== me;
      items.push({ label: theirs ? t('Usuń (moderacja)') : t('Usuń'), icon: 'fa-trash', danger: true, run: () => void deleteMessage(m, theirs) });
    }
    return items;
  }

  /** The composer's new text for a message (the main process encrypts it for the members of now); true when saved. */
  async function saveEdit(groupId: string, id: number, text: string): Promise<boolean> {
    if (text.length > MAX_MESSAGE) return (deps.toast(t('Wiadomość jest za długa (maks. {0} znaków).', MAX_MESSAGE), true), false);
    const res = await act(() => api.socialApi('POST', `/v1/groups/${groupId}/messages/${id}/edit`, { text }));
    if (res?.message) replaced(res.message);
    return !!res;
  }

  async function deleteMessage(m: GroupMessage, theirs: boolean) {
    const who = group(m.group)?.members.find((x) => x.id === m.from)?.name ?? '?';
    const ok = await confirmDialog({
      title: t('Usunąć wiadomość?'),
      body: [el('p', { className: 'muted', textContent: theirs ? t('Wiadomość od {0} zniknie u wszystkich w grupie. Tego nie da się cofnąć.', who) : t('Zniknie u wszystkich w grupie. Tego nie da się cofnąć.') })],
      ok: t('Usuń'), danger: true,
    });
    if (!ok) return;
    const res = await act(() => api.socialApi('DELETE', `/v1/groups/${m.group}/messages/${m.id}`));
    if (res?.message) replaced(res.message);
  }

  /** Takes a message's picture down (the message stays with "Zdjęcie usunięte"); the server tells the members. */
  async function removePicture(m: GroupMessage) {
    const ok = await confirmDialog({
      title: t('Usunąć zdjęcie?'),
      body: [el('p', { className: 'muted', textContent: t('Zniknie u wszystkich w grupie, a wiadomość zostanie z napisem „Zdjęcie usunięte”. Tego nie da się cofnąć.') })],
      ok: t('Usuń'), danger: true,
    });
    if (ok) await act(() => api.socialApi('DELETE', `/v1/groups/${m.group}/messages/${m.id}/image`));
  }

  /** The Multimedia panel of a group or clan chat (chatMediaPanel.ts): who may take down whose pictures as for messages. */
  function openMedia(g: Group) {
    const nameOf = (id: string) => g.members.find((x) => x.id === id)?.name ?? (id === deps.me() ? t('Ty') : '?');
    openMediaPanel(groupSource({
      api, group: { id: g.id, name: g.clan && clan ? clan.name : g.name }, me: deps.me, name: nameOf,
      mayModerate: (author) => {
        const mod = chats.get(g.id)?.moderator;
        const role = g.clan && clan?.chat === g.id ? clan.members.find((x) => x.id === author)?.role : undefined;
        return mod === 'all' || (mod === 'members' && (role === undefined || role === 'member'));
      },
      messages: () => (chats.get(g.id)?.messages ?? []).filter((m) => !m.event),
      jump: (id) => {
        if (open !== g.id) void select(g.id);
        void revealMessage(id, { has: () => !!chats.get(g.id)?.messages.some((m) => m.id === id), more: () => chats.get(g.id)?.more !== false, loadOlder: () => loadOlder(), box: () => parts?.messages });
      },
    }), { api, toast: deps.toast, errorText: deps.errorText });
  }

  /** A message's new version (edited or deleted, here or elsewhere). */
  function replaced(m: GroupMessage) {
    const chat = chats.get(m.group);
    if (chat) chat.messages = replaceMessage(chat.messages, m);
    if (editingId === m.id) {
      editingId = undefined;
      // deleted while being edited: the composer lets go of it
      if (m.deleted) deps.editGone?.();
    }
    if (m.group === open && parts) renderMessages();
  }

  function renderChat(head: HTMLElement, messages: HTMLElement, typing: HTMLElement) {
    parts = { head, messages, typing };
    const g = group(open);
    if (!g) return;
    typing.textContent = '';
    const actions: Node[] = [];
    // the chat's pictures (server 0.9.36+)
    const mediaBtn = el('button', { type: 'button', className: 'icon-btn feature-chatImages', title: t('Multimedia') }, icon('fa-photo-film'));
    mediaBtn.addEventListener('click', () => openMedia(g));
    actions.push(mediaBtn);
    if (g.clan) {
      const manage = el('button', { type: 'button', className: 'icon-btn', title: t('Członkowie klanu') }, icon('fa-users'));
      manage.addEventListener('click', () => openClan());
      actions.push(manage);
    } else {
      const add = el('button', { type: 'button', className: 'icon-btn', title: t('Dodaj znajomych') }, icon('fa-user-plus'));
      add.addEventListener('click', () => pickFriends(g));
      const rename = el('button', { type: 'button', className: 'icon-btn', title: t('Zmień nazwę') }, icon('fa-pen'));
      rename.addEventListener('click', () => renameGroup(g));
      const leave = el('button', { type: 'button', className: 'icon-btn danger', title: t('Opuść grupę') }, icon('fa-right-from-bracket'));
      leave.addEventListener('click', () => void leaveGroup(g));
      actions.push(add, rename, leave);
    }
    const others = g.members.filter((m) => m.id !== deps.me());
    const subtitle = g.clan && clan
      ? t('[{0}] · {1}/{2} online', clan.tag, clan.members.filter((m) => m.online).length, clan.members.length)
      : t('Członkowie ({0}): {1}', g.members.length, others.map((m) => m.name).join(', '));
    // a narrow window: the buttons that do not fit wait in "more" (the last ones first)
    const btns = actions as HTMLButtonElement[];
    const more = el('button', { type: 'button', className: 'icon-btn hidden', title: t('Więcej') }, icon('fa-ellipsis'));
    more.addEventListener('click', () => openMenu(more, foldedItems(btns)));
    const names = el('div', { className: 'grow fr-names' }, el('b', { textContent: g.clan && clan ? clan.name : g.name }), el('small', { className: 'muted', textContent: subtitle }));
    head.replaceChildren(groupAvatar(g), names, ...actions, more);
    fitChatHead(head, names, btns, more);
    renderMessages();
  }

  function renderMessages() {
    if (!parts) return;
    const box = parts.messages;
    const chat = open ? chats.get(open) : undefined;
    const g = group(open);
    if (!chat || !g) return box.replaceChildren(el('div', { className: 'fr-placeholder' }, el('span', { className: 'spinner' })));
    const me = deps.me();
    const names = new Map(g.members.map((m) => [m.id, m.name]));
    const nodes: Node[] = [];
    const keysNotice = deps.historyNotice?.(chat.messages.some((m) => m.unreadable || m.image?.unreadable));
    if (keysNotice) nodes.push(keysNotice);
    if (!chat.messages.length) nodes.push(el('div', { className: 'fr-placeholder' }, icon('fa-users'), el('p', { className: 'muted', textContent: t('Napisz pierwszą wiadomość do grupy.') })));
    const day = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
    const time = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' });
    let lastDay = '';
    let lastFrom = '';
    let lastAt = 0;
    for (const m of chat.messages) {
      const d = day.format(m.at);
      if (d !== lastDay) {
        nodes.push(el('div', { className: 'fr-day', textContent: d }));
        lastFrom = '';
      }
      lastDay = d;
      if (m.event) {
        nodes.push(el('div', { className: 'fr-event', textContent: eventText(m.event), title: new Date(m.at).toLocaleString(locale()) }));
        lastFrom = '';
        continue;
      }
      const mine = m.from === me;
      const grouped = m.from === lastFrom && m.at - lastAt < 5 * 60_000;
      const gif = !m.deleted && !m.unreadable && !m.image ? parseGifText(m.text) : undefined;
      const bubble = m.deleted ? tombstone() : m.image ? deps.imageCard(m.image, mine) : m.imageRemoved ? removedCard(m.imageRemoved, mine) : gif ? gifCard(gif, mine, m.encrypted)
        : el('div', { className: `fr-bubble${m.unreadable ? ' unreadable' : ''}`, textContent: m.text });
      if (m.editedAt && !m.deleted && !m.image && !m.imageRemoved && !gif) bubble.append(editedLabel(m.editedAt));
      if (m.encrypted && !m.image && !m.imageRemoved && !m.deleted && !gif) bubble.append(el('i', { className: 'fa-solid fa-lock fr-lock', title: t('Zaszyfrowana od nadawcy do odbiorcy') }));
      const row = el('div', { className: `fr-msg${mine ? ' mine' : ''}${grouped ? ' grouped' : ''}${editingId === m.id ? ' editing' : ''}`, title: new Date(m.at).toLocaleString(locale()) },
        withMenu(bubble, messageMenu(g, m, chat)),
        grouped ? '' : el('small', { className: 'fr-time', textContent: mine ? time.format(m.at) : `${names.get(m.from) ?? '?'} · ${time.format(m.at)}` }));
      row.dataset.mid = String(m.id);
      nodes.push(row);
      lastFrom = m.from;
      lastAt = m.at;
    }
    box.replaceChildren(...nodes);
  }

  // ---------- windows ----------

  /** A small window of our own (dialog.ts). */
  const modal = modalWindow;

  /** A new group (name and friends), or more friends for `into`. */
  function pickFriends(into?: Group) {
    const inside = new Set(into?.members.map((m) => m.id) ?? []);
    const friends = deps.friends().filter((f) => !inside.has(f.id));
    const max = GROUP_SIZE - (into ? into.members.length : 1);
    const name = control<HTMLInputElement>('input', { placeholder: t('Nazwa grupy'), maxLength: 32 });
    const checks = friends.map((f) => ({ f, box: control<HTMLInputElement>('input', { type: 'checkbox', value: f.id }) }));
    const counter = el('small', { className: 'muted' });
    const update = () => {
      const n = checks.filter((c) => c.box.checked).length;
      counter.textContent = t('{0} z {1}', n, max);
      for (const c of checks) c.box.disabled = !c.box.checked && n >= max;
    };
    checks.forEach((c) => c.box.addEventListener('change', update));
    update();
    const cancel = el('button', { type: 'button' }, t('Anuluj'));
    const go = el('button', { type: 'button', className: 'primary' }, icon(into ? 'fa-user-plus' : 'fa-users'), into ? t(' Dodaj') : t(' Utwórz grupę'));
    const done = modal(into ? t('Dodaj do „{0}”', into.name) : t('Nowa grupa'), [
      ...(into ? [] : [name]),
      el('p', { className: 'muted', textContent: t('Tylko znajomi. Każdy w grupie widzi wiadomości od chwili dołączenia; są szyfrowane jak rozmowy prywatne.') }),
      el('div', { className: 'fr-party-pick fr-group-pick' }, ...(checks.length ? checks.map(({ f, box }) => el('label', { className: f.online ? '' : 'is-offline' }, box, f.name))
        : [el('small', { className: 'muted', textContent: into ? t('Wszyscy Twoi znajomi już tu są.') : t('Nie masz jeszcze znajomych.') })])),
      counter,
    ], [cancel, go]);
    cancel.addEventListener('click', done);
    go.addEventListener('click', async () => {
      const members = checks.filter((c) => c.box.checked).map((c) => c.f.id);
      if (!members.length) return deps.toast(t('Wybierz przynajmniej jednego znajomego.'), true);
      if (!into && !name.value.trim()) return deps.toast(t('Wpisz nazwę grupy.'), true);
      go.disabled = true;
      const res = await act(() => into ? api.socialApi('POST', `/v1/groups/${into.id}/members`, { members }) : api.socialApi('POST', '/v1/groups', { name: name.value.trim(), members }));
      go.disabled = false;
      if (!res?.group) return;
      done();
      groups = [res.group, ...groups.filter((g) => g.id !== res.group.id)];
      void select(res.group.id);
    });
    (into ? checks[0]?.box : name)?.focus();
  }

  function renameGroup(g: Group) {
    const name = control<HTMLInputElement>('input', { value: g.name, maxLength: 32 });
    const cancel = el('button', { type: 'button' }, t('Anuluj'));
    const go = el('button', { type: 'button', className: 'primary' }, t('Zapisz'));
    const done = modal(t('Nazwa grupy'), [name], [cancel, go]);
    cancel.addEventListener('click', done);
    const save = async () => {
      const res = await act(() => api.socialApi('POST', `/v1/groups/${g.id}/name`, { name: name.value.trim() }));
      if (res?.group) {
        done();
        await refresh();
      }
    };
    go.addEventListener('click', save);
    name.addEventListener('keydown', (e) => e.key === 'Enter' && save());
    name.focus();
    name.select();
  }

  /** Tag and name fields, for founding a clan or renaming it. */
  function clanFields(tag = '', name = '') {
    const tagInput = control<HTMLInputElement>('input', { placeholder: t('Tag, np. WOLF'), value: tag, maxLength: 5, className: 'fr-tag-input' });
    const nameInput = control<HTMLInputElement>('input', { placeholder: t('Nazwa klanu'), value: name, maxLength: 32 });
    const preview = el('small', { className: 'muted' });
    const update = () => {
      tagInput.value = tagInput.value.replace(/[^A-Za-z0-9]/g, '');
      preview.textContent = validTag(tagInput.value) ? t('Tak zobaczą Cię inni: [{0}] Twój nick', tagInput.value) : t('Tag: 2–5 liter lub cyfr, bez spacji.');
    };
    tagInput.addEventListener('input', update);
    update();
    return { tagInput, nameInput, row: el('div', { className: 'row fr-clan-fields' }, tagInput, nameInput), preview };
  }

  function createClan() {
    const f = clanFields();
    const cancel = el('button', { type: 'button' }, t('Anuluj'));
    const go = el('button', { type: 'button', className: 'primary' }, icon('fa-shield-halved'), t(' Załóż klan'));
    const done = modal(t('Nowy klan'), [
      el('p', { className: 'muted', textContent: t('Tag klanu widać przy Twoim nicku w launcherze, a w grze na liście graczy i nad głową u graczy ze SlashClient. Do klanu dołącza się na zaproszenie.') }),
      f.row, f.preview,
    ], [cancel, go]);
    cancel.addEventListener('click', done);
    go.addEventListener('click', async () => {
      if (!validTag(f.tagInput.value)) return deps.toast(t('Tag: 2–5 liter lub cyfr, bez spacji.'), true);
      go.disabled = true;
      const res = await act(() => api.socialApi('POST', '/v1/clans', { tag: f.tagInput.value, name: f.nameInput.value.trim() }), t('Klan założony.'));
      go.disabled = false;
      if (!res) return;
      done();
      takeClan(res);
      await refresh();
      if (clan) void select(clan.chat);
    });
    f.tagInput.focus();
  }

  /** The clan window: members (online first within each role), invites, and what the role allows. */
  function openClan() {
    if (!clan) return;
    let done: () => void = () => {};
    const draw = () => {
      done();
      if (clan) done = clanWindow(clan, draw);
    };
    draw();
  }

  function clanWindow(c: Clan, redraw: () => void): () => void {
    const me = deps.me();
    const call = async (method: string, path: string, body?: unknown, ok?: string) => {
      const res = await act(() => api.socialApi(method, path, body), ok);
      if (res) {
        takeClan(res);
        redraw();
      }
    };
    const members = el('div', { className: 'fr-clan-members' });
    const sorted = [...c.members].sort((a, b) => Number(b.online) - Number(a.online));
    const order: ClanRole[] = ['owner', 'officer', 'member'];
    sorted.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
    for (const m of sorted) {
      const buttons: Node[] = [];
      if (m.id !== me && clanMay(c.role, 'setRole', m.role)) {
        const promote = el('button', { type: 'button', className: 'icon-btn', title: m.role === 'officer' ? t('Odbierz oficera') : t('Mianuj oficerem') }, icon(m.role === 'officer' ? 'fa-angles-down' : 'fa-angles-up'));
        promote.addEventListener('click', () => call('POST', `/v1/clans/members/${m.id}/role`, { role: m.role === 'officer' ? 'member' : 'officer' }));
        const crown = el('button', { type: 'button', className: 'icon-btn', title: t('Przekaż klan') }, icon('fa-crown'));
        crown.addEventListener('click', async () => {
          if (await confirmDialog({ title: t('Przekazać klan {0}?', m.name), body: [el('p', { className: 'muted', textContent: t('{0} zostanie założycielem, a Ty oficerem.', m.name) })], ok: t('Przekaż') })) await call('POST', '/v1/clans/owner', { user: m.id });
        });
        buttons.push(promote, crown);
      }
      if (m.id !== me && clanMay(c.role, 'kick', m.role)) {
        const kick = el('button', { type: 'button', className: 'icon-btn danger', title: t('Wyrzuć z klanu') }, icon('fa-user-minus'));
        kick.addEventListener('click', async () => {
          if (await confirmDialog({ title: t('Wyrzucić {0} z klanu?', m.name), body: [], ok: t('Wyrzuć'), danger: true })) await call('DELETE', `/v1/clans/members/${m.id}`);
        });
        buttons.push(kick);
      }
      members.append(el('div', { className: `fr-row${m.online ? '' : ' is-offline'}` }, deps.avatar(m, { status: m.status }),
        el('div', { className: 'grow fr-names' }, el('b', { textContent: m.id === me ? t('{0} (Ty)', m.name) : m.name }),
          el('small', { className: `muted fr-role-${m.role}`, textContent: `${roleText(m.role)} · ${m.online ? t('online') : t('offline')}` })),
        ...buttons));
    }
    const body: Node[] = [
      el('p', { className: 'muted', textContent: t('{0}/{1} online · klan od {2}', c.members.filter((m) => m.online).length, c.members.length, new Date(c.createdAt).toLocaleDateString(locale())) }),
      members,
    ];
    if (c.tagHidden !== undefined) {
      // the tag off my nick for others (friends' lists, the game); the clan and its chat stay
      const hide = control<HTMLInputElement>('input', { type: 'checkbox', checked: c.tagHidden });
      hide.addEventListener('change', () => void call('POST', '/v1/clans/mine/hide-tag', { hidden: hide.checked }, hide.checked ? t('Tag klanu ukryty.') : t('Tag klanu znów widać przy Twoim nicku.')));
      body.push(el('label', { className: 'check fr-share' }, hide, t(' Ukryj tag klanu przy moim nicku')));
    }
    if (clanMay(c.role, 'invite')) {
      const handle = control<HTMLInputElement>('input', { placeholder: t('Nick gracza'), maxLength: 32 });
      const invite = el('button', { type: 'button', className: 'primary' }, icon('fa-paper-plane'), t(' Zaproś'));
      const go = () => handle.value.trim() && call('POST', '/v1/clans/invites', { handle: handle.value.trim() }, t('Wysłano zaproszenie do klanu.'));
      invite.addEventListener('click', go);
      handle.addEventListener('keydown', (e) => e.key === 'Enter' && go());
      body.push(el('h3', { textContent: t('Zaproś do klanu') }), el('div', { className: 'row' }, handle, invite));
      for (const inv of c.invites ?? []) {
        const cancel = el('button', { type: 'button', className: 'icon-btn', title: t('Anuluj zaproszenie') }, icon('fa-xmark'));
        cancel.addEventListener('click', () => call('DELETE', `/v1/clans/invites/${inv.id}`));
        body.push(el('div', { className: 'fr-row is-offline' }, deps.avatar(inv), el('div', { className: 'grow fr-names' }, el('b', { textContent: inv.name }), el('small', { className: 'muted', textContent: t('czeka na odpowiedź') })), cancel));
      }
    }
    if (clanMay(c.role, 'logo')) body.push(...logoSection(c, call, redraw));
    if (clanMay(c.role, 'rename')) {
      const f = clanFields(c.tag, c.name);
      const save = el('button', { type: 'button' }, t('Zapisz'));
      save.addEventListener('click', () => call('POST', '/v1/clans/rename', { tag: f.tagInput.value, name: f.nameInput.value.trim() }, t('Zapisano.')));
      body.push(el('h3', { textContent: t('Tag i nazwa') }), f.row, el('div', { className: 'row' }, f.preview, save));
    }
    const leave = el('button', { type: 'button', className: 'danger' }, icon(c.role === 'owner' ? 'fa-trash' : 'fa-right-from-bracket'), c.role === 'owner' ? t(' Usuń klan') : t(' Opuść klan'));
    leave.addEventListener('click', async () => {
      if (await leaveClan(c)) closeWindow();
    });
    body.push(el('div', { className: 'row fr-clan-leave' }, leave));
    const closeWindow = modal(`[${c.tag}] ${c.name}`, body, []);
    return closeWindow;
  }

  /** "Logo klanu": the logo (or the tag where it would be), and changing or removing it. */
  function logoSection(c: Clan, call: (method: string, path: string, body?: unknown, ok?: string) => Promise<void>, redraw: () => void): Node[] {
    const big = (ready?: () => void) => {
      const box = clanAvatar(c, ready);
      box.classList.add('fr-clan-logo-preview');
      return box;
    };
    // a logo still loading takes its place in the window when it comes
    const preview = big(() => {
      deps.changed();
      preview.replaceWith(big());
    });
    const file = control<HTMLInputElement>('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', className: 'hidden' });
    const change = el('button', { type: 'button' }, icon('fa-image'), c.logo ? t(' Zmień logo') : t(' Dodaj logo'));
    change.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const picked = file.files?.[0];
      file.value = '';
      if (!picked || !api.socialSetClanLogo) return;
      change.disabled = true;
      const png = await logoFromFile(picked).catch(() => undefined);
      change.disabled = false;
      if (!png) return deps.toast(t('Nie udało się odczytać obrazka.'), true);
      // shown first as it will look; sent only on "Zapisz logo"
      stageLogo({
        preview, tools: parts.filter((n): n is HTMLElement => n instanceof HTMLElement && n !== file), png, el: el as never,
        labels: { save: t('Zapisz logo'), cancel: t('Anuluj') },
        save: async (data) => {
          const res = await act(() => api.socialSetClanLogo!(data), t('Zapisano logo klanu.'));
          if (!res) return false;
          takeClan(res);
          redraw();
          return true;
        },
      });
    });
    const parts: Node[] = [change, file];
    if (c.logo) {
      const remove = el('button', { type: 'button', className: 'danger' }, icon('fa-trash'), t(' Usuń logo'));
      remove.addEventListener('click', async () => {
        if (await confirmDialog({ title: t('Usunąć logo klanu?'), body: [el('p', { className: 'muted', textContent: t('Zamiast logo znów będzie widać tag klanu.') })], ok: t('Usuń'), danger: true })) await call('DELETE', '/v1/clans/mine/logo');
      });
      parts.push(remove);
    }
    return [
      el('h3', { textContent: t('Logo klanu') }),
      el('div', { className: 'row fr-clan-logo-row' }, preview,
        el('small', { className: 'muted grow', textContent: t('Kwadratowy obrazek (PNG, JPG, WebP lub GIF), zmniejszany do 64×64. Widać go w launcherze i w grze zamiast tagu.') }),
        ...parts),
    ];
  }

  // ---------- live events ----------

  /** Handles the events about groups and clans; false for the others. */
  function onEvent(e: any): boolean {
    switch (e.type) {
      case 'groups':
        // its history has the change too: read again in the open chat, and later in one that is not open
        if (e.id && open !== e.id) chats.delete(e.id);
        void refresh().then(() => {
          if (e.id && open === e.id) void reloadNewest();
        });
        return true;
      case 'group-message': {
        const m: GroupMessage = e.message;
        if (!group(m.group)) {
          void refresh();
          return true;
        }
        addMessage(m);
        if (m.from !== deps.me()) {
          if (m.group === watched()) markRead(true);
          else if (!m.event) {
            const g = group(m.group)!;
            const who = g.members.find((x) => x.id === m.from)?.name ?? '?';
            const title = g.clan ? `[${g.clan.tag}] ${clan?.name ?? g.name}` : g.name;
            const text = gifFallback(m.text);
            if (!document.hasFocus()) void api.notify?.(title, `${who}: ${text}`, { view: 'friends' }).catch(() => undefined);
            else deps.toast(t('{0} · {1}: {2}', title, who, text.length > 100 ? `${text.slice(0, 97)}…` : text));
          }
        }
        deps.changedSoon();
        return true;
      }
      // edited or deleted: only the new version, no toast
      case 'group-message-edit':
      case 'group-message-delete':
        if (e.message) replaced(e.message as GroupMessage);
        return true;
      // read on another device of ours (the phone, the game)
      case 'read': {
        const g = e.by === deps.me() ? group(e.group) : undefined;
        if (g) noLongerUnread(g);
        return !!g;
      }
      case 'clan':
        if (e.invite) deps.toast(t('{0} zaprasza Cię do klanu [{1}] {2}.', e.invite.by?.name ?? '?', e.invite.tag, e.invite.name));
        if (e.kicked) deps.toast(t('Usunięto Cię z klanu [{0}].', e.kicked.tag), true);
        void refresh();
        return true;
    }
    return false;
  }

  return {
    refresh,
    catchUp,
    sections,
    onEvent,
    renderChat,
    send,
    sendPicture,
    saveEdit,
    /** The composer let go of the message it was editing. */
    stopEditing: () => {
      if (editingId === undefined) return;
      editingId = undefined;
      renderMessages();
    },
    loadOlder,
    markRead,
    /** Messages became readable here (history handed over, chat password): the chats are fetched again. */
    reloadHistory: () => {
      chats.clear();
      if (open) void loadOlder();
    },
    /** The open group, if one is open (instead of a friend). */
    active: () => (open && group(open) ? open : undefined),
    deselect: () => {
      open = undefined;
    },
    unread: () => groups.reduce((n, g) => n + g.unread, 0) + invites.length,
    // as others see me: none while I hide it
    myTag: () => (clan?.tagHidden ? undefined : clan?.tag),
    clear: () => {
      groups = [];
      clan = null;
      invites = [];
      open = undefined;
      chats.clear();
    },
  };
}
