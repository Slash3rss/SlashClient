// The chat's encryption as the app uses it: this phone's key (made once per account, kept in
// IndexedDB), published to the server so friends' launchers encrypt for it, and the friends' and
// groups' keys asked for when sealing a message (kept a little, like the launcher does).

import { api, bytes, idbGet, idbSet } from './api.js';
import { decrypt, encrypt, groupAad, groupDevices, isEncrypted, newDeviceKey, openImage, parseImageKey } from './crypto.js';
import { t } from './i18n.js';

let own;
let me = '';
let removed = false;
/** The player removed this phone from their devices, so the server no longer takes its key. */
export const keyRemoved = () => removed;
const userKeys = new Map();
const groupKeys = new Map();
/** Opened pictures' keys, by the picture's id. */
const imageKeys = new Map();
/**
 * Message keys handed over to this phone by the player's launcher (server 0.9.47+, chatKeys.ts),
 * for the history from before the phone had its key: by "m12:text" / "g7:image".
 */
const wraps = new Map();
let wrapsAfter = 0;

/** The handed-over keys again (all of them the first time, then what is new); how many came. An older server has none. */
export async function wrapsChanged() {
  if (!own) return 0;
  let added = 0;
  for (;;) {
    const res = await api('GET', `/v1/chat-keys/wraps?device=${own.device}&after=${wrapsAfter}`).catch(() => undefined);
    if (!res?.wraps) return added;
    added += res.wraps.length;
    for (const w of res.wraps) {
      wraps.set(`${w.kind}${w.id}:${w.field}`, { by: w.by, pub: w.pub, iv: w.iv, ct: w.ct });
      wrapsAfter = Math.max(wrapsAfter, w.seq);
    }
    if (!res.next) return added;
  }
}

/** What the player's other devices show for this phone ("Urządzenia" in the launcher). */
function deviceName() {
  const ua = navigator.userAgent;
  return `SlashClient Web · ${/iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : 'Linux'}`;
}

/**
 * A new key for this phone, kept for good. Safari on the iPhone cannot keep the browser's own X25519
 * key in its storage (the write fails without a word): a phone that kept nothing made a new key at
 * every start, and the launcher asked about a "new device" each time. So the key is read back after
 * it is written, and when it did not stay, it is made as plain bytes instead, which every browser keeps.
 */
async function keepNewKey(slot) {
  for (const native of [undefined, false]) {
    const key = await newDeviceKey(native);
    const kept = await idbSet(slot, key).then(() => idbGet(slot)).catch((err) => console.error('klucz czatu:', err));
    if (kept?.device === key.device && kept.privateKey) return key;
  }
  // nothing stays (a private window): this start's key, a new one next time
  return newDeviceKey(false);
}

/** This phone's key for the account (made the first time), published to the server. */
export async function startKeys(userId) {
  me = userId;
  userKeys.clear();
  groupKeys.clear();
  wraps.clear();
  wrapsAfter = 0;
  const slot = `chat:${userId}`;
  try {
    own = await idbGet(slot).catch(() => idbGet(slot));
    // (a key kept without its private part is no key)
    if (!own?.privateKey) own = await keepNewKey(slot);
  } catch (err) {
    // the storage does not answer now: a key for this start only. The kept one may be fine, and written over it would take the history with it
    console.error('klucz czatu:', err);
    own = await newDeviceKey(false);
  }
  // every start: the server keeps each member's most recent devices, this one among them
  removed = false;
  await publishKey().catch((err) => {
    removed = err.code === 'device_revoked';
    console.error('klucz czatu:', err);
  });
  await wrapsChanged();
}

const publishKey = () => api('POST', '/v1/keys', { device: own.device, pub: own.publicKey, name: deviceName() });

/** A new key in place of the removed one (the player asked for it). */
export async function renewKey() {
  own = await keepNewKey(`chat:${me}`);
  await publishKey();
  removed = false;
  wraps.clear();
  wrapsAfter = 0;
  userKeys.clear();
  groupKeys.clear();
}

/** A friend's (or our own) devices changed: asked again next time. */
export function keysChanged(userId) {
  userKeys.delete(userId);
  groupKeys.clear();
}
export const groupsChanged = () => groupKeys.clear();

/** Every device key seen for a player while the app is open: a message is checked against its sender's keys (a device removed meanwhile still counts). */
const seenKeys = new Map();

async function keysOf(userId) {
  const hit = userKeys.get(userId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.keys;
  // kept while it is asked, so a page of messages from one friend asks once; `past` (servers 0.9.84+) only checks older messages
  const keys = api('GET', `/v1/keys/${userId}`).then(({ keys, past }) => {
    const seen = seenKeys.get(userId) ?? new Set();
    for (const k of [...keys.map((d) => d.pub), ...(past ?? [])]) seen.add(k);
    seenKeys.set(userId, seen);
    return keys;
  });
  userKeys.set(userId, { at: Date.now(), keys });
  keys.catch(() => userKeys.get(userId)?.keys === keys && userKeys.delete(userId));
  return keys;
}

/** The keys a player's messages may come from; undefined when they could not be fetched (tried twice), as the launcher then does not mark them. */
const sendersOf = (userId) => keysOf(userId).catch(() => keysOf(userId)).then(() => seenKeys.get(userId), () => undefined);

/**
 * Whether a message surely comes from `from` (main.ts `openMessageText`): its key is one of their
 * devices' (ours for our own), and a key handed over later came from a device of this account.
 */
async function fromSender(opened, from, group) {
  const theirs = group ? await groupSendersOf(group, from, opened.sender) : await sendersOf(from);
  if (!theirs) return true;
  const mine = new Set([own.publicKey, ...((await sendersOf(me)) ?? [])]);
  return (theirs.has(opened.sender) || (from === me && mine.has(opened.sender))) && (!opened.handedBy || mine.has(opened.handedBy));
}

/** A group's keys to encrypt for, asked once for a page of messages; `checked`: the server (0.9.89+) also said who the messages may come from. */
function groupInfo(group, maxAge = 60_000) {
  const hit = groupKeys.get(group);
  if (hit && Date.now() - hit.at < maxAge) return hit.info;
  const info = api('GET', `/v1/groups/${group}/keys`).then(({ keys, senders }) => {
    for (const [user, pubs] of Object.entries(senders ?? {})) seenKeys.set(user, new Set([...(seenKeys.get(user) ?? []), ...pubs]));
    return { keys, checked: !!senders };
  });
  groupKeys.set(group, { at: Date.now(), info });
  info.catch(() => groupKeys.get(group)?.info === info && groupKeys.delete(group));
  return info;
}

/** The keys a group message of `from` may come from; undefined when the server cannot tell. A key not seen yet (a member's new device) is asked for again. */
async function groupSendersOf(group, from, sender) {
  for (const maxAge of [60_000, 2_000]) {
    if (seenKeys.get(from)?.has(sender)) break;
    const info = await groupInfo(group, maxAge).catch(() => groupInfo(group)).catch(() => undefined);
    if (!info?.checked) return undefined;
  }
  return seenKeys.get(from) ?? new Set();
}

/** A direct message as it goes to the server: for the friend's devices and ours (as it is when the friend has no key: an old launcher). */
export async function sealDirect(to, text) {
  if (!own || text.length > 2000) return text;
  const [theirs, mine] = await Promise.all([keysOf(to), keysOf(me)]);
  if (!theirs.length) return text;
  const devices = [...theirs, ...mine.filter((d) => d.device !== own.device), { device: own.device, pub: own.publicKey }];
  return encrypt(text, own, devices, `${me}|${to}`);
}

export async function sealGroup(group, text) {
  if (!own || text.length > 2000) return text;
  return encrypt(text, own, groupDevices((await groupInfo(group)).keys, own), groupAad(group, me));
}

/** A message with its text (and its picture's key) opened when this phone can; `aad` is the conversation's. */
async function openWith(m, aad, kind) {
  const out = { ...m };
  const verified = async (opened) => !opened || (await fromSender(opened, m.from, kind === 'g' ? m.group : undefined));
  if (m.image?.id) {
    const opened = own && isEncrypted(m.image.key) ? await decrypt(m.image.key, own, aad, wraps.get(`${kind}${m.id}:image`)) : undefined;
    // a picture whose key is not surely the friend's stays closed
    const key = opened && (await verified(opened)) ? parseImageKey(opened.text) : undefined;
    if (key) imageKeys.set(m.image.id, key);
    out.image = { id: m.image.id, w: key?.w, h: key?.h, unreadable: !key };
  }
  if (!isEncrypted(m.text)) return out;
  const opened = own ? await decrypt(m.text, own, aad, wraps.get(`${kind}${m.id}:text`)) : undefined;
  if (!opened) return { ...out, text: t('Wiadomość zaszyfrowana dla innego urządzenia.'), encrypted: true, unreadable: true };
  // opened, but with a key that is none of the sender's devices: not shown as the friend's words
  return (await verified(opened)) ? { ...out, text: opened.text, encrypted: true } : { ...out, text: t('[Nie można potwierdzić nadawcy] {0}', opened.text), encrypted: true, unverified: true };
}
export const openDirect = (m) => openWith(m, `${m.from}|${m.to}`, 'm');
export const openGroup = (m) => openWith(m, groupAad(m.group, m.from), 'g');

/** A picture from a message, downloaded and decrypted, as a data: address (the app's pages allow only those). */
const pictures = new Map();
export async function pictureUrl(id) {
  if (pictures.has(id)) return pictures.get(id);
  const key = imageKeys.get(id);
  if (!key) throw new Error('no_key');
  const data = await openImage(await bytes(`/v1/images/${id}`), key);
  const url = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(new Blob([data], { type: key.type }));
  });
  pictures.set(id, url);
  return url;
}
