import { SkinViewer, WalkingAnimation, IdleAnimation } from 'skinview3d';
import { CosmeticPreview, cosmeticIcon } from './cosmeticPreview';
import { MOVE_ICONS, ringThumbnail } from './ringMovePreview';
import { OUR_PET_MODELS } from './ourPetModels';
import { gameIcon } from './gameIcon';
import { createFriends, socialErrorText } from './friends';
import { createProfileFiles } from './profileFiles';
import { initProfileSharing } from './profileShare';
import { createMediaTools, type ConvertState } from './mediaTools';
import { openPackPreview } from './packPreview';
import { openProjectDetails } from './projectDetails';
import { createPopularSource, friendsBadge, serverKey, type PopularContent, type PopularServer } from './friendsPopular';
import { initCloudProfiles } from './cloudProfiles';
import { initVersionMove } from './versionMove';
import { initJavaChoice } from './javaChoice';
import { createAchievements } from './achievements';
import { buyWithConfirm } from './sparkShop';
import { renderSets, type CosmeticSet } from './cosmeticSets';
import { safeColor } from './rankBadge';
import { createReferrals } from './referrals';
import { currencyName, sparks } from '../shared/sparks';
import { openSkinEditor } from './skinEditor';
import { getLang, LANGUAGES, locale, lookup, setLang, t } from '../shared/i18n';
import { fileErrorText } from '../shared/fileErrors';
import type { SlashApi } from '../main/preload';
import { BENCH_SCENES, benchTips, comparableBefore, type BenchTip } from '../shared/benchTips';
import { createConfigEditor } from './configEditor';
import { createDiskCleanup } from './diskCleanup';
import { createKeyConflicts } from './keyConflicts';
import { createToolSettings } from './toolSettings';
import { createSupportCard } from './support';
import { lineLevel } from './logLevel';
import { openPlayerProfile } from './playerProfile';
import { applyRememberedTheme, applyTheme, CUSTOM, THEMES, themeOf, type Theme } from './themes';
import { betaUpdatesOffered, featureOn, featuresKnown, initFeatures, offlineSkinsOffered, onFeatures } from './features';
import { initSeason, SEASONS, type SeasonId } from './season';
import { isPerfPreset, partOn, PERF_PARTS, suggestedPreset, type PerfPart, type PerfPreset } from '../shared/perfPresets';
import { checkLegalNotices, createLegalCard } from './legal';
import { createWiki } from './wiki';
import { createServerPages } from './serverPages';
import { ask, confirmDialog, modalWindow } from './dialog';
import { createWizard } from './wizard';
import { createProfileWizard, installMissingPerf, presetAbout, presetName } from './profileWizard';
import { showPiNotes } from './piNotes';
import { trackUnsaved } from './unsaved';
import { createSessionSummary } from './sessionSummary';
import { createLauncherNews } from './launcherNews';
import { askDependants, depsDetails, modsCount, pickOrphans } from './modDepsUi';
import { showContextMenu } from './contextMenu';
import { brokenBy, orphansAfter, planChange, type ModNode } from '../shared/modDeps';
import { selectAllVisible, selectRange, visibleSelection } from '../shared/selection';
import { hudRuns, hudVersionsFor, newerLoaderNeeded, NO_HUD, type HudVersions, quiltLacks } from '../shared/hudLoaders';

declare global {
  interface Window {
    slash: SlashApi;
  }
}

interface PublicAccount { id: string; type: 'offline' | 'msa'; name: string; uuid: string }
interface Profile {
  /** The Minecraft account this profile always plays as. */
  accountId?: string;
  id: string; name: string; versionId: string; loader: 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge'; loaderVersion: string; gameDir: string; memoryMb: number;
  jvmArgs: string; javaPath: string; javaVendor?: '' | 'mojang' | 'temurin' | 'graalvm' | 'zulu'; width: number; height: number;
  icon: string; iconVersion: number; syncOptions: boolean; sharedPacks?: boolean; hud?: boolean; iconFile?: string;
  modpack?: { projectId: string; versionId: string; versionNumber: string; title: string; source?: 'curseforge' };
  playTimeMs?: number; lastPlayedAt?: number; jvmPreset?: 'default' | 'g1' | 'zgc';
  perfPreset?: PerfPreset; perfOff?: PerfPart[];
  lastTarget?: { kind: 'server'; address: string } | { kind: 'world'; folder: string; name: string };
}

/** "12 h 30 min", "45 min", "mniej niż minuta". */
function fmtPlaytime(ms = 0): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return t('mniej niż minuta');
  const h = Math.floor(minutes / 60);
  return h ? t('{0} h {1} min', h, minutes % 60) : t('{0} min', minutes);
}

/** "2 godziny temu" in the UI language. */
function fmtAgo(at: number): string {
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const s = (at - Date.now()) / 1000;
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]] as const) {
    if (Math.abs(s) >= size) return rtf.format(Math.round(s / size), unit);
  }
  return rtf.format(0, 'minute');
}
interface PublicStore {
  accounts: PublicAccount[];
  profiles: Profile[];
  settings: { msClientId: string; selectedProfileId?: string; selectedAccountId?: string; closeOnLaunch: boolean; consoleWindow?: boolean; theme?: string; themeAccent?: string; systemNotifications?: boolean; notificationSound?: boolean; taskbarBadge?: boolean; launcherWindow?: string; reduceMotion?: boolean; seasonalLook?: boolean; seasonTheme?: string; linuxInstallAsked?: boolean; defaultMemoryMb?: number; autoMemory?: boolean; benchDisplay?: '' | 'fullscreen' | 'borderless'; javaVendor?: string; discordEnabled: boolean; discordJoinButton?: boolean; language: string; serverProfiles?: Record<string, string>; socialUrl: string; updateChannel?: 'stable' | 'beta'; sharedPerAccount?: string[]; referralPromptSkipped?: string[] };
  running: boolean;
  /** Profiles whose game runs now (several can at once). */
  runningProfiles?: string[];
  dataDir: string;
  systemMemoryMb: number;
  platform?: string;
  arch?: string;
  board?: string;
  hudVersions?: HudVersions;
}
interface VersionInfo { id: string; type: string }

const api = window.slash;
// the theme of the last start at once, so the splash is already in its colours (themes.ts)
let currentTheme: Theme = applyRememberedTheme();
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

let store: PublicStore;
/** The usual logo of the side bar and the splash: with a DEV or BETA tag (season.ts goes back to it and puts the tag on its own). */
let plainLogo = 'logo.png';
let logoTag = '';
/**
 * The splash's usual logo: the animated one (the S cut again, scripts/make-loading-logo.py), unless the logo has
 * a DEV or BETA tag or animations are kept to a minimum. It starts and ends as logo.png, so the swap is not seen.
 */
function splashLogo(): string {
  const reduced = !!store?.settings?.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  return plainLogo === 'logo.png' && !reduced ? 'logo-slash.webp' : plainLogo;
}
/** The splash's usual logo again (still or moving as the settings say), unless it shows the season's. */
function refreshSplashLogo() {
  const img = document.querySelector<HTMLImageElement>('.splash-logo');
  const src = img?.getAttribute('src');
  if (img && (src === 'logo.png' || src === 'logo-slash.webp' || src === plainLogo)) img.src = splashLogo();
}
refreshSplashLogo();
let versions: VersionInfo[] = [];
let editingId: string | undefined;
let launching = false;
/** The game of the profile picked on the Play tab runs now (other profiles may run too). */
const selectedRunning = () => (store.runningProfiles ?? []).includes($<HTMLSelectElement>('#play-profile').value);

// ---------- helpers ----------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

// ---------- translation of the page ----------

/**
 * Translates plain texts in the page (static HTML and texts set from code) by
 * looking them up in the dictionary. Originals are remembered so switching back
 * to Polish works without a restart. Game logs, MOTDs and articles are left alone.
 */
const originals = new WeakMap<Text, string>();
/** What we last wrote into each node/attribute, to tell our own changes apart from the app's (observer callbacks run later). */
const written = new WeakMap<Text, string>();
const writtenAttrs = new WeakMap<Element, Record<string, string>>();
const attrOriginals = new WeakMap<Element, Record<string, string>>();
const SKIP = '.log, .motd, .article, code, [data-no-i18n]';
const ATTRS = ['placeholder', 'title'] as const;

function translateText(node: Text) {
  // new text from the app (not our own translation) becomes the original
  if (!originals.has(node) || written.get(node) !== node.data) originals.set(node, node.data);
  if (node.parentElement?.closest(SKIP)) return;
  const orig = originals.get(node)!;
  const trimmed = orig.trim();
  if (!trimmed) return;
  const translated = lookup(trimmed);
  const next = translated ? orig.replace(trimmed, translated) : orig;
  written.set(node, next);
  if (node.data !== next) node.data = next;
}

function translateAttrs(elm: Element) {
  if (elm.closest(SKIP)) return;
  const orig = attrOriginals.get(elm) ?? {};
  const mine = writtenAttrs.get(elm) ?? {};
  for (const attr of ATTRS) {
    const value = elm.getAttribute(attr);
    if (value === null) continue;
    if (orig[attr] === undefined || mine[attr] !== value) orig[attr] = value;
    const next = lookup(orig[attr]) ?? orig[attr];
    mine[attr] = next;
    if (value !== next) elm.setAttribute(attr, next);
  }
  attrOriginals.set(elm, orig);
  writtenAttrs.set(elm, mine);
}

function translateTree(root: Node) {
  if (root instanceof Text) return translateText(root);
  if (!(root instanceof Element)) return;
  translateAttrs(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof Text) translateText(n);
    else translateAttrs(n as Element);
  }
}

new MutationObserver((records) => {
  for (const r of records) {
    if (r.type === 'characterData') {
      const node = r.target as Text;
      if (written.get(node) !== node.data) translateText(node);
    } else if (r.type === 'attributes') {
      const elm = r.target as Element;
      if (writtenAttrs.get(elm)?.[r.attributeName!] !== elm.getAttribute(r.attributeName!)) translateAttrs(elm);
    } else r.addedNodes.forEach(translateTree);
  }
}).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });

/** Switches the UI language and refreshes the texts kept outside the DOM. */
function applyLanguage(lang: string) {
  setLang(lang);
  document.documentElement.lang = getLang();
  translateTree(document.body);
  $('#log').dataset.empty = t('Tu pojawią się logi gry.');
  $('#news-lang-hint').textContent = getLang() === 'pl' ? t('Nowości z Minecrafta są dostępne tylko po angielsku.') : '';
}

// ---------- loading & entrance animations ----------

/** Staggered fade/slide-in for freshly rendered items. */
function appear<T extends Element>(nodes: T[], start = 0): T[] {
  nodes.forEach((n, i) => {
    n.classList.add('appear');
    (n as unknown as HTMLElement).style.setProperty('--i', String(Math.min(start + i, 14)));
  });
  return nodes;
}

/**
 * Items that come in with an animation do it once: a list hidden and shown again (another tab, pane
 * or view and back) would otherwise play it anew, as if everything had just been loaded.
 */
const ENTRANCE = '.appear, .stat-card, .day-chart div, .rank-row, .rank-bar i, .ss-history-row, .sp-review, .lib-choice';
document.addEventListener('animationend', (e) => {
  const n = e.target;
  if (!(n instanceof HTMLElement) || !n.matches(ENTRANCE)) return;
  n.classList.remove('appear');
  n.style.animation = 'none';
});

const sk = (cls = '') => el('div', { className: `sk ${cls}` });

/** Placeholder rows with a shimmer, shaped like the content that is loading. */
function skeletons(kind: 'server' | 'project' | 'news' | 'shot', n: number): HTMLElement[] {
  return Array.from({ length: n }, (_, i) => {
    const card =
      kind === 'server' ? el('div', { className: 'server skeleton-card' }, sk('icon big'), el('div', { className: 'server-main' }, sk('title'), sk('short'), sk('line')), el('div', { className: 'server-side' }, sk('short'), sk('btn')))
      : kind === 'project' ? el('div', { className: 'project skeleton-card' }, sk('icon'), el('div', { className: 'project-main' }, sk('title'), sk('line'), sk('short')), el('div', { className: 'project-actions' }, sk('btn')))
      : kind === 'news' ? el('div', { className: 'news-card skeleton-card' }, sk('thumb'), el('div', {}, sk('short'), sk('title'), sk('line'), sk('line')))
      : el('div', { className: 'shot skeleton-card' }, sk('thumb'));
    card.style.setProperty('--i', String(i));
    card.classList.add('appear');
    return card;
  });
}

/** Every <img> fades in once loaded instead of popping in. */
function fadeImage(img: HTMLImageElement) {
  if (img.classList.contains('fade')) return;
  img.classList.add('fade');
  const done = () => img.classList.add('loaded');
  if (img.complete && img.naturalWidth) done();
  else {
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
  }
}
new MutationObserver((records) => {
  for (const r of records) r.addedNodes.forEach((n) => {
    if (n instanceof HTMLImageElement) fadeImage(n);
    else if (n instanceof HTMLElement) n.querySelectorAll('img').forEach(fadeImage);
  });
}).observe(document.body, { childList: true, subtree: true });

/** Shows a spinner in a button while `work` runs. */
async function busy<T>(button: HTMLButtonElement, work: () => Promise<T>, label?: string): Promise<T> {
  const before = [...button.childNodes];
  button.classList.add('busy');
  button.disabled = true;
  button.replaceChildren(el('span', { className: 'spinner' }), ...(label ? [label] : before.filter((n) => n.nodeType === Node.TEXT_NODE)));
  try {
    return await work();
  } finally {
    button.classList.remove('busy');
    button.disabled = false;
    button.replaceChildren(...before);
  }
}

/** Strips Electron's "Error invoking remote method 'x': Error:" prefix and puts raw system errors in words. */
function errorText(err: unknown): string {
  const text = String((err as Error)?.message ?? err)
    .replace(/^Error invoking remote method '[^']+': /, '')
    .replace(/^(?:[A-Z][A-Za-z]*Error|Error): /, '');
  if (text.startsWith('social:')) return socialErrorText(text.slice(7));
  // a raw network failure that slipped through: say it in words
  if (/^fetch failed$|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT/.test(text)) return t('Brak połączenia z internetem. Sprawdź połączenie i spróbuj ponownie.');
  // a file error (EPERM, ENOSPC…) in plain words; its code and paths only in the log
  const plain = fileErrorText(text);
  if (plain !== undefined) {
    console.warn(text);
    return plain;
  }
  return text;
}

/** Slides a notification out, then removes it. */
function dismiss(card: HTMLElement) {
  if (card.classList.contains('leaving')) return;
  card.classList.add('leaving');
  card.dispatchEvent(new Event('notif-gone'));
  card.addEventListener('animationend', () => card.remove(), { once: true });
  setTimeout(() => card.remove(), 400); // in case animations are off
}

/**
 * Removes a notification after `ms`; the countdown waits while the mouse is over it. A timer does
 * the counting: the shrinking bar is only a picture, and animations stop with "reduce motion" or
 * in a window in the background, which used to leave notifications on screen for good.
 */
function dismissLater(card: HTMLElement, ms: number) {
  const bar = el('div', { className: 'notif-timer' });
  bar.style.animationDuration = `${ms}ms`;
  card.append(bar);
  let left = ms;
  let startedAt = Date.now();
  let timer = setTimeout(() => dismiss(card), left);
  card.addEventListener('mouseenter', () => {
    clearTimeout(timer);
    left = Math.max(800, left - (Date.now() - startedAt));
  });
  card.addEventListener('mouseleave', () => {
    startedAt = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => dismiss(card), left);
  });
}

/**
 * Notifications stack in the top right corner. Running tasks always stay; finished
 * cards and toasts beyond the newest few go away, so a burst never overflows the window.
 */
const MAX_CARDS = 5;
function trimStack() {
  const cards = [...document.querySelectorAll<HTMLElement>('#tasks .task:not(.leaving)')];
  let room = MAX_CARDS - cards.filter((c) => !c.classList.contains('notif') && !c.classList.contains('done') && !c.classList.contains('failed')).length;
  for (const c of cards) {
    const running = !c.classList.contains('notif') && !c.classList.contains('done') && !c.classList.contains('failed');
    if (running) continue;
    if (room > 0) room--;
    else dismiss(c);
  }
}
/** Installs the downloaded update; with a game running it waits for it to close (quitting would end the game). */
async function installUpdateNow() {
  if ((await api.installUpdate()) === 'after-game') toast(t('Aktualizacja zainstaluje się, gdy zamkniesz grę lub skończy się instalacja.'));
}

function toast(message: string, isError = false, action?: { label: string; run: () => void; icon?: string; onGone?: () => void }) {
  const close = el('button', { type: 'button', className: 'notif-close', title: t('Zamknij') }, el('i', { className: 'fa-solid fa-xmark' }));
  const text = el('div', { className: 'notif-text', textContent: message });
  const card = el('div', { className: `task notif${isError ? ' failed' : ''}`, role: isError ? 'alert' : 'status' },
    el('i', { className: `notif-icon fa-solid ${isError ? 'fa-circle-exclamation' : action ? action.icon ?? 'fa-gamepad' : 'fa-circle-check'}` }),
    text,
    close);
  if (action) {
    const go = el('button', { type: 'button', className: 'primary notif-action' }, action.label);
    let acted = false;
    go.addEventListener('click', () => {
      acted = true;
      dismiss(card);
      action.run();
    });
    text.append(go);
    // closed, timed out or pushed out of the stack without the button: whatever waited on it can go on
    if (action.onGone) card.addEventListener('notif-gone', () => acted || action.onGone!(), { once: true });
  }
  close.addEventListener('click', () => dismiss(card));
  $('#tasks').prepend(card);
  // an invite stays long enough to be seen
  dismissLater(card, action ? 20000 : isError ? 9000 : 4500);
  trimStack();
}

async function guard<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    toast(errorText(err), true);
    return undefined;
  }
}

// ---------- player heads, cut from the real skin ----------

/**
 * Heads are drawn from the skin texture the launcher already gets from Mojang
 * (face 8×8 at (8,8) plus the hat/hair overlay at (40,8)), instead of relying on
 * a third-party avatar service that sometimes answers with Steve.
 */
const heads = new Map<string, string>();
const headRequests = new Map<string, Promise<string | undefined>>();

function headFor(accountId: string): Promise<string | undefined> {
  if (!headRequests.has(accountId)) {
    headRequests.set(accountId, (async () => {
      const skin = await api.getSkin(accountId).catch(() => undefined);
      if (!skin) return undefined;
      const img = new Image();
      img.src = skin.dataUrl;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
      ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
      const url = canvas.toDataURL('image/png');
      heads.set(accountId, url);
      return url;
    })());
  }
  return headRequests.get(accountId)!;
}

/** An <img> that shows the account's head as soon as it has been cut from the skin. */
function avatar(account: { id: string }) {
  const img = el('img', { alt: '' });
  img.style.imageRendering = 'pixelated';
  const known = heads.get(account.id);
  if (known) img.src = known;
  else headFor(account.id).then((url) => url && (img.src = url));
  return img;
}

function versionLabel(id: string): string {
  if (id === 'latest-release') return t('Najnowsze wydanie');
  if (id === 'latest-snapshot') return t('Najnowszy snapshot');
  return id;
}

const LOADER_NAMES = { vanilla: '', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' } as const;

function profileLabel(p: Profile): string {
  const loader = LOADER_NAMES[p.loader ?? 'vanilla'];
  return loader ? `${versionLabel(p.versionId)} · ${loader}${p.loaderVersion ? ` ${p.loaderVersion}` : ''}` : versionLabel(p.versionId);
}

// ---------- SlashClient HUD in the profile form ----------

/** Says whether the HUD will be in the game with the loader and version picked in the form. */
function renderHudHint() {
  const form = $<HTMLFormElement>('#profile-form');
  const loader = (form.elements.namedItem('loader') as HTMLSelectElement).value;
  const version = resolvedVersion((form.elements.namedItem('versionId') as HTMLSelectElement | HTMLInputElement).value);
  // vanilla profiles get it through a hidden Fabric, like Feather; Quilt runs Fabric mods; NeoForge and Forge have builds of their own
  const supported = hudVersionsFor(loader, store.hudVersions ?? NO_HUD);
  const newer = newerLoaderNeeded(loader, version, (form.elements.namedItem('loaderVersion') as HTMLSelectElement).value, store.hudVersions ?? NO_HUD);
  const hint = !supported.length && (loader === 'forge' || loader === 'neoforge')
    ? t('jeszcze nie dla {0}; działa w profilach vanilla, Fabric i Quilt', LOADER_NAMES[loader])
    : newer ? (loader === 'quilt' ? t('potrzebuje Quilt Loadera {0} albo nowszego', newer) : t('potrzebuje {0} {1} albo nowszego', LOADER_NAMES[loader as keyof typeof LOADER_NAMES], newer))
    : supported.includes(version)
      ? t('FPS, ping, CPS, pancerz, klawisze i więcej. W grze Prawy Shift otwiera edycję.')
      : t('jeszcze nie dla {0}; dostępny dla {1}', version, supported.join(', ') || '—');
  $('#hud-hint').textContent = hint;
}
$('#hud-copy').addEventListener('click', async () => {
  if (!editingId) return;
  if ((await guard(() => api.copyHudCode(editingId!))) !== undefined) toast(t('Skopiowano kod HUD. Wklej go znajomemu albo w innym profilu.'));
});
$('#hud-paste').addEventListener('click', async () => {
  if (!editingId) return;
  if ((await guard(() => api.pasteHudCode(editingId!))) !== undefined) toast(t('Wczytano ustawienia HUD z kodu. Zobaczysz je przy następnym uruchomieniu gry.'));
});
$('#profile-form').addEventListener('change', (e) => {
  const name = (e.target as HTMLInputElement).name;
  if (name === 'loader' || name === 'versionId' || name === 'loaderVersion') renderHudHint();
  if (name === 'syncOptions') renderSharedAccounts();
});

// ---------- navigation ----------

document.querySelectorAll<HTMLButtonElement>('.nav').forEach((btn) =>
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${btn.dataset.view}`));
    updateSkinRendering();
  }),
);

/**
 * The 3D skin preview renders every frame (~8% CPU): only while it can be seen and
 * the launcher is the active window; in the background it stops on its last frame.
 */
function updateSkinRendering() {
  if (!skinViewer) return;
  // paused only when nobody can see it (a window in the background still shows the preview)
  skinViewer.renderPaused = !$('#view-accounts').classList.contains('active') || document.hidden;
}
document.addEventListener('visibilitychange', updateSkinRendering);

// "Masz niezapisane zmiany" for the profile's and the launcher's settings; a form with changes is not
// filled again by a store update (the player's edits stay until they save or go back)
let loadedProfileId: string | undefined;
/** The game version, loader and its version the form was filled with (a modpack update can change them meanwhile). */
let loadedVersion = '';
const versionKey = (p: Profile) => JSON.stringify([p.versionId, p.loader ?? 'vanilla', p.loaderVersion ?? '']);
const profileLabelUnsaved = () => t('w profilu „{0}”', store.profiles.find((p) => p.id === loadedProfileId)?.name ?? '');
const profileUnsaved = trackUnsaved($<HTMLFormElement>('#profile-form'), {
  label: () => profileLabelUnsaved(),
  revert: () => {
    const profile = store.profiles.find((p) => p.id === loadedProfileId);
    if (profile) loadProfileForm(profile);
  },
});
const settingsUnsaved = trackUnsaved($<HTMLFormElement>('#settings-form'), {
  label: () => t('w ustawieniach launchera'),
  revert: () => renderSettings(),
  // saved as soon as they change
  autosaved: ['reduceMotion', 'seasonalLook', 'launcherWindow', 'language'],
});

// ---------- rendering ----------

function render() {
  renderPlay();
  renderContentProfiles();
  renderProfiles();
  renderAccounts();
  renderSettings();
}

function fillSelect(select: HTMLSelectElement, items: { value: string; label: string }[], selected?: string) {
  select.replaceChildren(...items.map(({ value, label }) => el('option', { value, textContent: label, selected: value === selected })));
}

// ---------- memory recommendation ----------

let memoryRecommendation: { mb: number; mods: number } | undefined;
const gb = (mb: number) => (mb / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 });

function renderMemoryHint(currentMb: number) {
  const system = store.systemMemoryMb;
  const parts = [t('Komputer ma {0} GB RAM', gb(system))];
  if (memoryRecommendation) {
    parts.push(memoryRecommendation.mods
      ? t('zalecane {0} GB ({1} modów)', gb(memoryRecommendation.mb), memoryRecommendation.mods)
      : t('zalecane {0} GB', gb(memoryRecommendation.mb)));
  }
  const tooMuch = currentMb > system - 4096;
  if (tooMuch) parts.push(t('zostaw co najmniej 4 GB dla systemu'));
  $('#memory-hint-text').textContent = parts.join(' · ');
  $('#memory-hint').classList.toggle('warn', tooMuch);
  $('#memory-recommended').classList.toggle('hidden', !memoryRecommendation || memoryRecommendation.mb === currentMb);
}

$('#memory-recommended').addEventListener('click', () => {
  if (!memoryRecommendation) return;
  const slider = $<HTMLFormElement>('#profile-form').elements.namedItem('memoryMb') as HTMLInputElement;
  slider.value = String(memoryRecommendation.mb);
  $('#memory-value').textContent = `${memoryRecommendation.mb} MB`;
  renderMemoryHint(memoryRecommendation.mb);
});

// ---------- modpack of a profile ----------

let modpackLatest: ProjectVersion | undefined;

function renderModpackBox(profile: Profile) {
  const pack = profile.modpack;
  $('#modpack-box').classList.toggle('hidden', !pack);
  if (!pack) return;
  $('#modpack-title').textContent = pack.title;
  $('#modpack-version').textContent = pack.versionNumber;
  const upd = $<HTMLButtonElement>('#modpack-update');
  const newer = modpackLatest && modpackLatest.projectId === pack.projectId && modpackLatest.id !== pack.versionId ? modpackLatest : undefined;
  upd.classList.toggle('hidden', !newer);
  if (newer) upd.replaceChildren(el('i', { className: 'fa-solid fa-circle-arrow-up' }), t('Aktualizuj do {0}', newer.versionNumber));
  if (!modpackLatest || modpackLatest.projectId !== pack.projectId) $('#modpack-status').textContent = '';
}

$('#modpack-check').addEventListener('click', () => {
  const profile = store.profiles.find((p) => p.id === editingId);
  if (!profile?.modpack) return;
  busy($<HTMLButtonElement>('#modpack-check'), async () => {
    const res = await guard(() => api.checkModpack(profile.id));
    if (!res) return;
    // another profile's form is open by now
    if (editingId !== profile.id) return;
    modpackLatest = res.latest;
    $('#modpack-status').textContent = res.latest && res.latest.id !== profile.modpack!.versionId
      ? t('Dostępna nowa wersja: {0}', res.latest.versionNumber)
      : t('Masz najnowszą wersję.');
    renderModpackBox(profile);
  });
});
$('#modpack-update').addEventListener('click', () => {
  const profile = store.profiles.find((p) => p.id === editingId);
  if (profile && modpackLatest) guard(() => api.updateModpack(profile.id, modpackLatest!.id)).then(() => {
    $('#modpack-status').textContent = '';
    offerManual(profile.id);
  });
});
$('#modpack-versions').addEventListener('click', async () => {
  const profile = store.profiles.find((p) => p.id === editingId);
  if (!profile?.modpack) return;
  const v = await chooseVersion({ title: profile.modpack.title, projectId: profile.modpack.projectId, type: 'modpack', currentVersionId: profile.modpack.versionId, profileId: profile.id, source: profile.modpack.source ?? 'modrinth' });
  if (v) guard(() => api.updateModpack(profile.id, v.id)).then(() => offerManual(profile.id));
});

// ---------- profile icons ----------

/** Blocks with a drawn fallback picture (img/blocks), used until a game has been downloaded. */
const FALLBACK_BLOCKS = ['grass', 'dirt', 'stone', 'sand', 'planks', 'log', 'diamond-ore', 'obsidian', 'netherrack'];
/** 3D icons drawn from the game's own textures, once the launcher has a game jar (blocks:textures). */
let blockIcons: Record<string, string> = {};

const blockNames = () => (Object.keys(blockIcons).length ? Object.keys(blockIcons) : FALLBACK_BLOCKS);

function blockIconUrl(kind: string): string {
  return blockIcons[kind] ?? `img/blocks/${FALLBACK_BLOCKS.includes(kind) ? kind : 'grass'}.png`;
}

function profileIconUrl(p: Profile): string {
  if (p.icon === 'custom' && p.iconFile) return `slash-media://local/?path=${encodeURIComponent(p.iconFile)}&v=${p.iconVersion}`;
  return blockIconUrl(p.icon?.startsWith('block:') ? p.icon.slice(6) : 'grass');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Plains grass colour: the game's grass texture is grey and tinted per biome. */
const GRASS_TINT = '#91bd59';

/** A 16×16 face, tinted like the game does for grass. */
function face(img: HTMLImageElement, tint?: string): CanvasImageSource {
  if (!tint) return img;
  const c = el('canvas', { width: 16, height: 16 });
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, 16, 16);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, 16, 16);
  // multiply fills the transparent pixels too: keep only the texture's own shape
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(img, 0, 0, 16, 16);
  return c;
}

/**
 * An isometric block like in the game's inventory: the top and two sides, the sides shaded,
 * every texel kept square-edged (no smoothing). Returns a PNG data URL.
 */
function drawBlock(top: CanvasImageSource, left: CanvasImageSource, right: CanvasImageSource): string {
  const size = 128;
  const c = el('canvas', { width: size, height: size });
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const w = 54, half = 31, h = 62, top0 = 2;
  const T = [size / 2, top0], R = [size / 2 + w, top0 + half], B = [size / 2, top0 + half * 2], L = [size / 2 - w, top0 + half];
  const paint = (src: CanvasImageSource, a: number, b: number, cc: number, d: number, e: number, f: number, shade: number) => {
    ctx.setTransform(a / 16, b / 16, cc / 16, d / 16, e, f);
    ctx.drawImage(src, 0, 0, 16, 16);
    if (shade) {
      ctx.fillStyle = `rgba(0, 0, 0, ${shade})`;
      ctx.fillRect(0, 0, 16, 16);
    }
  };
  // a hair of overlap closes the seams between faces
  paint(left, B[0] - L[0] + 0.5, B[1] - L[1], 0, h, L[0], L[1], 0.22);
  paint(right, R[0] - B[0], R[1] - B[1], 0, h, B[0] - 0.5, B[1], 0.42);
  paint(top, R[0] - T[0], R[1] - T[1], L[0] - T[0], L[1] - T[1], T[0], T[1] - 0.3, 0);
  return c.toDataURL('image/png');
}

/** Builds the 3D icons once the main process has found textures in a downloaded game. */
async function loadBlockIcons() {
  const res: { faces: Record<string, { top: string; side: string; front?: string; tint?: string }>; textures: Record<string, string> } | null =
    await api.blockTextures().catch(() => null);
  if (!res) return;
  const images: Record<string, HTMLImageElement> = {};
  await Promise.all(Object.entries(res.textures).map(async ([name, src]) => (images[name] = await loadImage(src))));
  const icons: Record<string, string> = {};
  for (const [kind, f] of Object.entries(res.faces)) {
    const tint = f.tint === 'grass' ? GRASS_TINT : undefined;
    icons[kind] = drawBlock(face(images[f.top], tint), images[f.front ?? f.side], images[f.side]);
  }
  blockIcons = icons;
  render();
}

function profileIconImg(p: Profile): HTMLImageElement {
  const img = el('img', { className: 'profile-icon', alt: '' });
  img.src = profileIconUrl(p);
  return img;
}

/** Block buttons, the profile's own picture (if any) and an upload button. */
function renderIconChoices(profile: Profile) {
  const current = profile.icon || 'block:grass';
  const choice = (value: string, src: string, title: string) => {
    const b = el('button', { type: 'button', className: `icon-choice${value === current ? ' selected' : ''}`, title }, el('img', { src, alt: '' }));
    b.addEventListener('click', () => guard(async () => {
      await api.setProfileIcon(profile.id, value === 'block:grass' ? '' : value);
    }));
    return b;
  };
  const items = blockNames().map((k) => choice(`block:${k}`, blockIconUrl(k), k));
  const upload = el('button', { type: 'button', className: 'icon-choice upload' }, el('i', { className: 'fa-regular fa-image' }), ` ${t('Własny obrazek…')}`);
  upload.addEventListener('click', () => guard(() => busy(upload, () => api.chooseProfileIcon(profile.id))));
  const library = el('div', { className: 'icon-library' });
  $('#icon-choices').replaceChildren(...items, upload, library);
  void renderIconLibrary(profile, library).catch(() => undefined);
}

/** "Your icons": every icon a profile got before (uploaded, from a modpack), for this profile to pick. */
async function renderIconLibrary(profile: Profile, box: HTMLElement) {
  const { icons, current } = await api.iconLibrary(profile.id) as { icons: { id: string; file: string }[]; current?: string };
  if (!box.isConnected || !icons.length) return;
  const choices = icons.map((icon) => {
    const chosen = profile.icon === 'custom' && icon.id === current;
    const b = el('button', { type: 'button', className: `icon-choice${chosen ? ' selected' : ''}`, title: t('Ustaw tę ikonę') },
      el('img', { src: `slash-media://local/?path=${encodeURIComponent(icon.file)}`, alt: '' }));
    b.addEventListener('click', () => guard(() => api.useLibraryIcon(profile.id, icon.id)));
    const remove = el('button', { type: 'button', className: 'icon-remove', title: t('Usuń z biblioteki (profile, które jej używają, ją zachowają)') }, el('i', { className: 'fa-solid fa-xmark' }));
    const wrap = el('div', { className: 'icon-library-item' }, b, remove);
    remove.addEventListener('click', () => guard(async () => {
      await api.removeLibraryIcon(icon.id);
      wrap.remove();
      if (!box.querySelector('.icon-library-item')) box.replaceChildren();
    }));
    return wrap;
  });
  box.replaceChildren(el('div', { className: 'icon-library-head', textContent: t('Twoje ikony') }), el('div', { className: 'icon-choices' }, ...choices));
}

// ---------- back to the game ----------

/** Servers' own icons (from a ping), by address: asked once per run. */
const continueFavicons = new Map<string, Promise<string | undefined>>();

function serverFavicon(address: string): Promise<string | undefined> {
  const key = address.toLowerCase();
  if (!continueFavicons.has(key)) {
    continueFavicons.set(key, Promise.resolve(api.pingServer(address)).then((r: { favicon?: string }) => r?.favicon, () => undefined));
  }
  return continueFavicons.get(key)!;
}

/** The server's icon in the card: the server list's at once, its own when the ping brings it; a world keeps the globe. */
function continueIcon(target: NonNullable<Profile['lastTarget']>) {
  const img = $<HTMLImageElement>('#continue-img'), glyph = $('#continue-icon');
  const show = (src: string | undefined) => {
    img.classList.toggle('hidden', !src);
    glyph.classList.toggle('hidden', !!src);
    if (src) img.src = src;
  };
  if (target.kind !== 'server') return show(undefined);
  const address = target.address;
  const listed = servers.find((s) => s.ip.toLowerCase() === address.toLowerCase());
  show(listed?.hasIcon ? `${LIST_API}/servers/${listed.id}/icon` : undefined);
  void serverFavicon(address).then((favicon) => {
    // still this server in the card
    const now = store.profiles.find((p) => p.id === $<HTMLSelectElement>('#play-profile').value)?.lastTarget;
    if (favicon && now?.kind === 'server' && now.address === address) show(favicon);
  });
}

function renderContinue(profile: Profile | undefined) {
  const box = $('#continue');
  const target = profile?.lastTarget;
  box.classList.toggle('hidden', !target || selectedRunning() || launching);
  if (!target || !profile) return;
  $('#continue-icon').className = target.kind === 'server' ? 'fa-solid fa-server' : 'fa-solid fa-earth-europe';
  continueIcon(target);
  $('#continue-where').textContent = target.kind === 'server'
    ? t('{0} · serwer', servers.find((s) => s.ip.toLowerCase() === target.address.toLowerCase())?.name ?? target.address)
    : t('{0} · świat', target.name);
  $('#continue-when').textContent = profile.lastPlayedAt ? t('Ostatnio {0}', fmtAgo(profile.lastPlayedAt)) : '';
}

$('#continue-play').addEventListener('click', () => {
  const profile = store.profiles.find((p) => p.id === $<HTMLSelectElement>('#play-profile').value);
  const target = profile?.lastTarget;
  if (!target) return;
  if (target.kind === 'server') startGame(target.address);
  else startGame(undefined, target.folder);
});

// ---------- dropdowns with pictures ----------

interface PickItem { value: string; label: string; sub?: string; img: string; pixelated?: boolean }

/**
 * Replaces a <select>'s look with a list that can show pictures. The real
 * <select> stays (hidden) and keeps the value, so the rest of the code reads it as before.
 */
function picker(select: HTMLSelectElement, items: PickItem[], empty = 'Brak', down = false) {
  let box = select.nextElementSibling as HTMLElement | null;
  if (!box?.classList.contains('picker')) {
    box = el('div', { className: down ? 'picker down' : 'picker' });
    select.classList.add('native-hidden');
    select.after(box);
  }
  const current = items.find((i) => i.value === select.value);
  const face = (item: PickItem | undefined) => {
    const img = el('img', { alt: '', className: item?.pixelated ? 'pixelated' : '' });
    img.src = item?.img ?? 'logo.png';
    return [img, el('span', { className: 'picker-text' }, el('b', { textContent: item?.label ?? empty }), el('small', { textContent: item?.sub ?? '' }))];
  };
  const button = el('button', { type: 'button', className: 'picker-button', disabled: !items.length }, ...face(current), el('i', { className: `fa-solid ${down ? 'fa-chevron-down' : 'fa-chevron-up'}` }));
  const menu = el('div', { className: 'picker-menu hidden' }, ...items.map((item) => {
    const row = el('button', { type: 'button', className: `picker-item${item.value === select.value ? ' selected' : ''}` }, ...face(item));
    row.addEventListener('click', () => {
      select.value = item.value;
      select.dispatchEvent(new Event('change'));
      menu.classList.add('hidden');
    });
    return row;
  }));
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    document.querySelectorAll('.picker-menu').forEach((m) => m !== menu && m.classList.add('hidden'));
    menu.classList.toggle('hidden');
  });
  box.replaceChildren(button, menu);
}

document.addEventListener('click', () => document.querySelectorAll('.picker-menu').forEach((m) => m.classList.add('hidden')));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll('.picker-menu').forEach((m) => m.classList.add('hidden'));
});

/** Head for the account picker; until it is ready the picker shows a placeholder and redraws once it is. */
function avatarUrl(accountId: string): string {
  const known = heads.get(accountId);
  if (!known) headFor(accountId).then((url) => url && renderPlay());
  return known ?? 'logo.png';
}

function renderPlay() {
  const profileSel = $<HTMLSelectElement>('#play-profile');
  const accountSel = $<HTMLSelectElement>('#play-account');
  fillSelect(profileSel, store.profiles.map((p) => ({ value: p.id, label: p.name })), store.settings.selectedProfileId);
  // a profile with its own account plays as it: the account picker follows the profile
  const own = store.profiles.find((p) => p.id === store.settings.selectedProfileId)?.accountId;
  const accountId = own && store.accounts.some((a) => a.id === own) ? own : store.settings.selectedAccountId;
  fillSelect(accountSel, store.accounts.map((a) => ({ value: a.id, label: `${a.name}${a.type === 'offline' ? ' (offline)' : ''}` })), accountId);
  if (store.accounts.length === 0) accountSel.append(el('option', { value: '', textContent: 'Brak kont' }));
  const runningIds = store.runningProfiles ?? [];
  picker(profileSel, store.profiles.map((p) => ({ value: p.id, label: p.name, sub: runningIds.includes(p.id) ? `${profileLabel(p)} · ${t('działa')}` : profileLabel(p), img: profileIconUrl(p), pixelated: p.icon !== 'custom' })));
  picker(accountSel, store.accounts.map((a) => ({ value: a.id, label: a.name, sub: a.type === 'msa' ? 'Microsoft' : 'Offline', img: avatarUrl(a.id), pixelated: true })), 'Brak kont');

  const profile = store.profiles.find((p) => p.id === profileSel.value) ?? store.profiles[0];
  $('#hero-title').textContent = profile?.name ?? 'Minecraft';
  // a long name in smaller letters, cut to two lines; the whole of it on hover
  $('#hero-title').classList.toggle('long', (profile?.name.length ?? 0) > 22);
  $('#hero-title').title = profile?.name ?? '';
  const heroIcon = $<HTMLImageElement>('#hero-icon');
  if (profile && heroIcon.getAttribute('src') !== profileIconUrl(profile)) heroIcon.src = profileIconUrl(profile);
  heroIcon.classList.toggle('custom', profile?.icon === 'custom');
  $('#hero-sub').textContent = profile
    ? [profileLabel(profile), `${profile.memoryMb} MB RAM`, profile.playTimeMs ? t('{0} gry', fmtPlaytime(profile.playTimeMs)) : ''].filter(Boolean).join(' · ')
    : '';
  renderContinue(profile);

  const btn = $<HTMLButtonElement>('#play-btn');
  const running = selectedRunning();
  btn.textContent = running ? 'ZATRZYMAJ' : launching ? t('URUCHAMIANIE…') : 'GRAJ';
  btn.classList.toggle('stop', running);
  btn.classList.toggle('starting', launching && !running);
  btn.disabled = launching;

}

/** Another profile about to be opened in the form: changes not saved yet are dropped only when the player says so (false: they stay). */
async function leaveProfile(next: string): Promise<boolean> {
  if (next === loadedProfileId || !profileUnsaved.isDirty()) return true;
  if (!(await ask(t('Porzucić niezapisane zmiany?'), t('Porzuć'), { detail: t('Zmiany {0} przepadną.', profileLabelUnsaved()), danger: true }))) return false;
  profileUnsaved.clean();
  return true;
}

function renderProfiles() {
  // the remembered profile may have been deleted: fall back to one that exists
  const exists = (id?: string) => !!id && store.profiles.some((p) => p.id === id);
  // a profile just made or copied does not take the form away from changes not saved yet
  if (profileUnsaved.isDirty() && exists(loadedProfileId)) editingId = loadedProfileId;
  if (!exists(editingId)) editingId = exists(store.settings.selectedProfileId) ? store.settings.selectedProfileId : store.profiles[0]?.id;
  $('#profile-list').replaceChildren(
    ...store.profiles.map((p) => {
      const li = el('li', { className: p.id === editingId && profilePane !== 'stats' ? 'selected' : '' },
        profileIconImg(p),
        el('div', { className: 'grow' }, p.name, el('small', { textContent: [profileLabel(p), p.playTimeMs ? fmtPlaytime(p.playTimeMs) : ''].filter(Boolean).join(' · ') })));
      li.title = p.name;
      const pick = async () => {
        const changed = editingId !== p.id;
        if (changed && !(await leaveProfile(p.id))) return false;
        editingId = p.id;
        if (profilePane === 'stats') showPane('settings');
        renderProfiles();
        return true;
      };
      li.addEventListener('click', () => {
        if (!li.querySelector('input')) void pick();
      });
      li.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        profileMenu(p, li, pick, e.clientX, e.clientY);
      });
      return li;
    }),
  );
  const profile = store.profiles.find((p) => p.id === editingId);
  if (profile && !(profileUnsaved.isDirty() && profile.id === loadedProfileId)) loadProfileForm(profile);
  // another profile now (picked, copied, made, imported, the last one deleted): its mods, worlds or configs in the open pane
  if (editingId !== paneProfileId) refreshPane();
}

/** Right-click on a profile in the list: its quick actions. */
function profileMenu(p: Profile, li: HTMLElement, pick: () => Promise<boolean>, x: number, y: number) {
  const i = store.profiles.findIndex((o) => o.id === p.id);
  const running = (store.runningProfiles ?? []).includes(p.id);
  // the actions of the profile's own buttons, on it
  const onIt = (button: string) => async () => {
    if (editingId !== p.id && !(await pick())) return;
    $(button).click();
  };
  const move = (delta: number) => () => void guard(() => api.moveProfile(p.id, delta));
  const pane = (name: ProfilePane) => () => openProfilePane(name, p.id);
  const last = p.lastTarget;
  const lastName = last?.kind === 'server' ? servers.find((s) => s.ip.toLowerCase() === last.address.toLowerCase())?.name ?? last.address : last?.name;
  showContextMenu(x, y, [
    running
      ? { icon: 'fa-stop', label: t('Zatrzymaj grę'), run: () => void guard(() => api.kill(p.id)), danger: true }
      : { icon: 'fa-play', label: t('Graj'), run: () => playFromJump({ profileId: p.id }), disabled: launching },
    // "Wróć do gry": where the last session ended, a server or a world
    ...(last && !running ? [{ icon: last.kind === 'server' ? 'fa-server' : 'fa-earth-europe', label: t('Wróć: {0}', lastName ?? ''), disabled: launching,
      run: () => playFromJump(last.kind === 'server' ? { profileId: p.id, server: last.address } : { profileId: p.id, world: last.folder }) }] : []),
    'line',
    { icon: 'fa-pen', label: t('Zmień nazwę'), run: () => renameInList(p, li) },
    { icon: 'fa-angles-up', label: t('Przenieś na górę'), run: move(-i), disabled: i <= 0 },
    { icon: 'fa-arrow-up', label: t('Przenieś wyżej'), run: move(-1), disabled: i <= 0 },
    { icon: 'fa-arrow-down', label: t('Przenieś niżej'), run: move(1), disabled: i >= store.profiles.length - 1 },
    'line',
    { icon: 'fa-puzzle-piece', label: t('Mody i zasoby'), run: pane('content') },
    { icon: 'fa-images', label: t('Światy i zrzuty'), run: pane('worlds') },
    { icon: 'fa-folder-open', label: t('Otwórz folder'), run: () => void guard(() => api.openProfileDir(p.id)) },
    { icon: 'fa-folder-tree', label: t('Folder modów'), run: () => void guard(() => api.openModsDir(p.id)) },
    'line',
    { icon: 'fa-camera', label: t('Zrób migawkę'), run: onIt('#snapshot-make'), disabled: running },
    { icon: 'fa-copy', label: t('Kopiuj profil'), run: onIt('#profile-duplicate') },
    { icon: 'fa-file-export', label: t('Eksportuj do pliku'), run: onIt('#profile-export') },
    { icon: 'fa-share-nodes', label: t('Udostępnij kodem'), run: onIt('#profile-share') },
    'line',
    { icon: 'fa-trash', label: t('Usuń profil'), run: onIt('#profile-delete'), danger: true, disabled: running },
  ]);
}

/** "Zmień nazwę": the name turns into a field on the row; Enter (or leaving it) saves, Esc puts it back. */
function renameInList(p: Profile, li: HTMLElement) {
  const box = li.querySelector('.grow');
  if (!box) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rename-input';
  input.value = p.name;
  input.maxLength = 64;
  input.setAttribute('aria-label', t('Nazwa profilu'));
  box.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (save && name && name !== p.name) {
      void guard(async () => {
        await api.renameProfile(p.id, name);
        // the form shows this profile with changes not saved yet: its name field follows, so saving keeps the new name
        if (loadedProfileId === p.id) ($<HTMLFormElement>('#profile-form').elements.namedItem('name') as HTMLInputElement).value = name;
      });
    } else renderProfiles();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

// ---------- profile panes: settings, mods, worlds, and the statistics of all profiles ----------

type ProfilePane = 'settings' | 'content' | 'worlds' | 'configs' | 'stats';
let profilePane: ProfilePane = 'settings';
/** The profile the open pane was last loaded for. */
let paneProfileId: string | undefined;
const configEditor = createConfigEditor($('#config-pane'), { api, toast, errorText });
createDiskCleanup($('#disk-card'), { api, toast, errorText });
const keyConflicts = createKeyConflicts($('#keys-card'), { api, toast, errorText });
createToolSettings($('#tools-card'), { api, toast, errorText });
// "Podsumowanie sesji" after the game closes, and the last ones on the statistics page (sessionSummary.ts)
const sessionSummary = createSessionSummary({
  api, toast,
  openGallery: (profileId, tab) => {
    openProfilePane('worlds', profileId);
    document.querySelector<HTMLButtonElement>(`#worlds-tab button[data-tab="${tab}"]`)?.click();
  },
});
const wiki = createWiki($('#wiki-root'), { api, toast, errorText });
document.querySelector('.nav[data-view="wiki"]')?.addEventListener('click', () => wiki.focus());
// "Wesprzyj projekt": opens the website's support page; the tier shown is asked again on each visit to Settings
const supportCard = createSupportCard($('#support-card'), { api, socialUrl: () => store?.settings.socialUrl ?? '', toast });
// the admin's feature switches and announcement banner (features.ts)
initFeatures({ api, socialUrl: () => store?.settings.socialUrl ?? '', openUrl: (url) => window.open(url, '_blank') });
// the network is back: friends see the player again now, not after the next reconnect try (up to a minute)
window.addEventListener('online', () => void api.socialReconnect?.().catch(() => undefined));
document.querySelector('.nav[data-view="settings"]')?.addEventListener('click', () => void supportCard.refresh());

/**
 * Settings in sections ("Ogólne", "Wygląd", "Gra i Java"…), all on one page: the bar on top scrolls to a
 * section and lights up the one the player is looking at.
 */
const settingsTabs = [...document.querySelectorAll<HTMLButtonElement>('#settings-tabs button')];
const markSettingsSection = (section: string) => settingsTabs.forEach((b) => b.classList.toggle('active', b.dataset.section === section));
/** Until this time the bar keeps the section just clicked (the smooth scroll passes the others on its way). */
let settingsScrollUntil = 0;
settingsTabs.forEach((b) =>
  b.addEventListener('click', () => {
    const section = b.dataset.section ?? 'general';
    markSettingsSection(section);
    settingsScrollUntil = Date.now() + 800;
    const card = document.querySelector<HTMLElement>(`.settings-grid > [data-section="${section}"]`);
    // the card lands just under the bar, however many lines the bar takes in a narrow window
    if (card) card.style.scrollMarginTop = `${$('#settings-tabs').offsetHeight + 20}px`;
    card?.scrollIntoView({ behavior: store?.settings?.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
$('#view-settings').addEventListener('scroll', () => {
  if (Date.now() < settingsScrollUntil) return;
  const view = $('#view-settings');
  // the section whose card starts closest above the bar's bottom edge (cards stand in two columns)
  const line = $('#settings-tabs').getBoundingClientRect().bottom + 40;
  // (side by side at the same height: the one already lit stays, so a click on the right column's card holds)
  const lit = document.querySelector<HTMLButtonElement>('#settings-tabs button.active')?.dataset.section;
  let best: HTMLElement | undefined;
  let bestTop = -Infinity;
  for (const card of document.querySelectorAll<HTMLElement>('.settings-grid > [data-section]')) {
    const top = card.getBoundingClientRect().top;
    if (top > line) continue;
    if (top > bestTop + 2 || (Math.abs(top - bestTop) <= 2 && card.dataset.section === lit)) {
      best = card;
      bestTop = Math.max(top, bestTop);
    }
  }
  // scrolled to the very end: the last sections never reach the bar, so the one picked stays lit while it is
  // on screen, and otherwise the last one lights up
  const atEnd = view.scrollTop + view.clientHeight >= view.scrollHeight - 4;
  const litCard = lit ? document.querySelector<HTMLElement>(`.settings-grid > [data-section="${lit}"]`) : null;
  const litOnScreen = !!litCard && litCard.getBoundingClientRect().top < view.getBoundingClientRect().bottom;
  if (atEnd) markSettingsSection(litOnScreen && lit ? lit : settingsTabs[settingsTabs.length - 1].dataset.section ?? '');
  else markSettingsSection(best?.dataset.section ?? 'general');
}, { passive: true });
// "O programie / Informacje prawne": the terms and the privacy policy on the website
createLegalCard($('#legal-card'), { socialUrl: () => store?.settings.socialUrl ?? '' });

function showPane(pane: ProfilePane) {
  profilePane = pane;
  document.querySelectorAll<HTMLElement>('.profile-pane').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== pane));
  document.querySelectorAll<HTMLButtonElement>('#profile-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.pane === pane));
  $('#profile-tabs').classList.toggle('hidden', pane === 'stats');
  $('#stats-entry').classList.toggle('selected', pane === 'stats');
  // mods, worlds and stats need the width: the profile list shrinks to icons
  $('.split.profiles').classList.toggle('compact', pane !== 'settings');
  // loaded once, below
  paneProfileId = editingId;
  renderProfiles();
  refreshPane();
}

/** Loads what the open pane shows, for the profile picked on the left. */
function refreshPane() {
  paneProfileId = editingId;
  if (profilePane === 'content') openContentPane();
  else if (profilePane === 'worlds') {
    renderContentProfiles();
    renderWorlds();
  } else if (profilePane === 'configs') configEditor.open(editingId);
  else if (profilePane === 'stats') renderStats();
}

document.querySelectorAll<HTMLButtonElement>('#profile-tabs button').forEach((b) =>
  b.addEventListener('click', () => showPane(b.dataset.pane as ProfilePane)));
$('#stats-entry').addEventListener('click', () => showPane('stats'));
// coming back to Profiles shows the open pane up to date
document.querySelector('.nav[data-view="profiles"]')?.addEventListener('click', () => refreshPane());

/** Opens Profiles on one pane, e.g. Mods from a hint elsewhere. */
async function openProfilePane(pane: ProfilePane, profileId?: string) {
  if (profileId && !(await leaveProfile(profileId))) return;
  if (profileId) editingId = profileId;
  showView('profiles');
  showPane(pane);
}

function renderVersionOptions(selected: string) {
  const snapshots = $<HTMLInputElement>('#show-snapshots').checked;
  const old = $<HTMLInputElement>('#show-old').checked;
  // the profile's own version is always there, also when Mojang's list is late or missing: saving the form must not change it
  const own = [selected, store.profiles.find((p) => p.id === loadedProfileId)?.versionId ?? ''];
  const list = versions.filter((v) => v.type === 'release' || (snapshots && v.type === 'snapshot') || (old && v.type.startsWith('old_')) || own.includes(v.id));
  for (const id of new Set(own)) if (id && !id.startsWith('latest-') && !list.some((v) => v.id === id)) list.unshift({ id, type: 'release' });
  fillSelect(
    $<HTMLSelectElement>('#version-select'),
    [
      { value: 'latest-release', label: t('Najnowsze wydanie') },
      { value: 'latest-snapshot', label: t('Najnowszy snapshot') },
      ...list.map((v) => ({ value: v.id, label: v.type === 'release' ? v.id : `${v.id} (${v.type.replace('old_', '')})` })),
    ],
    selected,
  );
}

// ---------- benchmark: results of the profile and starting a run ----------

interface BenchmarkResult {
  at: number; version: string; world?: string;
  /** Set when the run was on the SlashClient test scene; `scenes` are its parts. */
  scene?: string; scenes?: { id: string; avg: number; low1: number; frames: number; stutters: number }[];
  fps: { avg: number; low1: number; low01: number; median: number; min: number; max: number };
  frames: number; stutters: number; cpu?: number; gpu?: number;
  hardware?: { cpu?: string; gpu?: string; java?: string };
  settings: { renderDistance: number; simulationDistance?: number; width: number; height: number; vsync: boolean; maxFps: number; fullscreen: boolean; mods: number; memoryMb?: number };
}

const fmtFps = (v: number) => Math.round(v).toLocaleString(locale());

/** What was different between two runs, so a change in FPS has its likely reason next to it. */
function benchDiff(now: BenchmarkResult, before: BenchmarkResult): string[] {
  const out: string[] = [];
  const a = now.settings, b = before.settings;
  if (a.renderDistance !== b.renderDistance) out.push(t('zasięg {0} → {1}', b.renderDistance, a.renderDistance));
  if (a.mods !== b.mods) out.push(t('mody {0} → {1}', b.mods, a.mods));
  if (a.width !== b.width || a.height !== b.height) out.push(`${b.width}×${b.height} → ${a.width}×${a.height}`);
  if (a.vsync !== b.vsync) out.push(a.vsync ? t('VSync włączony') : t('VSync wyłączony'));
  if (now.version !== before.version) out.push(`${before.version} → ${now.version}`);
  return out;
}

async function renderBenchmarks(profileId: string) {
  const list = $('#bench-list');
  const runs: BenchmarkResult[] = (await guard(() => api.listBenchmarks(profileId))) ?? [];
  if (profileId !== editingId) return;
  if (!runs.length) {
    list.replaceChildren(el('p', { className: 'muted', textContent: t('Jeszcze nie było pomiaru w tym profilu.') }));
    return;
  }
  const best = Math.max(...runs.map((r) => r.fps.avg));
  // the newest test scene run shows its scenes open, older ones folded
  const newestScene = runs.find((r) => r.scenes?.length);
  list.replaceChildren(...runs.slice(0, 8).map((r, i) => {
    // test scene runs are compared with test scene runs, own worlds with own worlds
    const before = comparableBefore(runs, i);
    const change = before && before.fps.avg > 0 ? ((r.fps.avg - before.fps.avg) / before.fps.avg) * 100 : undefined;
    const bar = el('div', { className: 'bench-bar' }, el('div'));
    (bar.firstElementChild as HTMLElement).style.width = `${Math.max(4, (r.fps.avg / best) * 100).toFixed(1)}%`;
    const low = el('div', { className: 'bench-bar low' }, el('div'));
    (low.firstElementChild as HTMLElement).style.width = `${Math.max(2, (r.fps.low1 / best) * 100).toFixed(1)}%`;
    const details = [
      t('1% low {0}', fmtFps(r.fps.low1)), t('0,1% low {0}', fmtFps(r.fps.low01)), t('przycięcia: {0}', r.stutters),
      r.cpu !== undefined ? t('CPU {0}%', Math.round(r.cpu * 100)) : '', r.gpu !== undefined && r.gpu >= 0 ? t('GPU {0}%', Math.round(r.gpu)) : '',
    ].filter(Boolean).join(' · ');
    const setup = [`Minecraft ${r.version}`, t('zasięg {0}', r.settings.renderDistance), `${r.settings.width}×${r.settings.height}`, t('modów: {0}', r.settings.mods), r.settings.vsync ? 'VSync' : ''].filter(Boolean).join(' · ');
    const diff = before ? benchDiff(r, before) : [];
    return el('div', { className: 'bench-run' },
      el('div', { className: 'bench-top' },
        el('b', { className: 'bench-fps', textContent: t('{0} FPS', fmtFps(r.fps.avg)) }),
        change === undefined ? '' : el('span', { className: `bench-change ${change >= 0 ? 'up' : 'down'}`, textContent: `${change >= 0 ? '+' : ''}${change.toFixed(0)}%` }),
        r.scene ? el('span', { className: 'bench-kind scene', textContent: t('Scena testowa') }) : el('span', { className: 'bench-kind', textContent: r.world || t('Własny świat') }),
        el('small', { className: 'muted', textContent: new Date(r.at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) }),
        benchShareButton(r)),
      bar, low,
      el('small', { textContent: details }),
      el('small', { className: 'muted', textContent: setup + (diff.length ? ` · ${t('zmiana: {0}', diff.join(', '))}` : '') }),
      benchScenes(r, before, r === newestScene));
  }));
  renderBenchTips(profileId, runs[0]);
}

/**
 * The test scene's parts of a run: a bar of average FPS each (the 1% low darker inside it) and
 * the change since the scene's run before. Open for the newest such run, folded for older ones.
 */
function benchScenes(r: BenchmarkResult, before: BenchmarkResult | undefined, open: boolean): HTMLElement | string {
  if (!r.scenes?.length) return '';
  const max = Math.max(1, ...r.scenes.map((s) => s.avg));
  const rows = r.scenes.map((s) => {
    const old = before?.scenes?.find((b) => b.id === s.id);
    const change = old && old.avg > 0 ? ((s.avg - old.avg) / old.avg) * 100 : undefined;
    const bar = el('div', { className: 'bench-scene-bar' }, el('div'), el('div', { className: 'low' }));
    (bar.children[0] as HTMLElement).style.width = `${Math.max(2, (s.avg / max) * 100).toFixed(1)}%`;
    (bar.children[1] as HTMLElement).style.width = `${Math.max(1, (Math.min(s.low1, s.avg) / max) * 100).toFixed(1)}%`;
    const tone = change === undefined || Math.abs(change) < 3 ? '' : change > 0 ? 'up' : 'down';
    return el('div', { className: 'bench-scene' },
      el('span', { className: 'bench-scene-name', textContent: t(BENCH_SCENES[s.id] ?? s.id) }),
      bar,
      el('span', { className: 'bench-scene-fps', textContent: `${fmtFps(s.avg)} · ${fmtFps(s.low1)}` }),
      el('span', { className: `bench-scene-change ${tone}`, textContent: change === undefined ? '' : `${change >= 0 ? '+' : ''}${change.toFixed(0)}%` }));
  });
  const box = el('details', { className: 'bench-scenes' },
    el('summary', { textContent: t('Sceny: FPS średnio · 1% low · zmiana') }), ...rows);
  if (open) box.setAttribute('open', '');
  return box;
}

/** "Udostępnij": a link to the run and the computer it ran on (text on a server without such links), in the clipboard. */
function benchShareButton(r: BenchmarkResult): HTMLElement {
  const b = iconButton('fa-solid fa-share-nodes', t('Udostępnij wynik ze specyfikacją komputera'), async () => {
    b.disabled = true;
    const shared: { url?: string; text?: string } | undefined = await guard(() => api.shareBenchmark(r));
    b.disabled = false;
    if (shared?.url) toast(t('Skopiowano link do wyniku ze specyfikacją komputera. Wklej go na Discordzie albo na forum.'));
    else if (shared?.text) toast(t('Skopiowano wynik ze specyfikacją komputera. Wklej go na Discordzie albo na forum.'));
  }, 'bench-share');
  b.setAttribute('aria-label', t('Udostępnij wynik ze specyfikacją komputera'));
  return b;
}

/** Where the profile card's benchmark runs: the test scene first, then the profile's worlds. */
async function renderBenchTarget(profileId: string) {
  const select = $<HTMLSelectElement>('#bench-target');
  const keep = select.dataset.profile === profileId ? select.value : '';
  const scene = el('option', { value: '', textContent: t('Scena testowa SlashClient') });
  select.replaceChildren(scene);
  select.dataset.profile = profileId;
  const worlds: WorldInfo[] = (await guard(() => api.listWorlds(profileId))) ?? [];
  if (profileId !== editingId) return;
  // the scene's own world is the test scene itself
  select.append(...worlds.filter((w) => w.folder !== 'SlashClient Benchmark').map((w) => el('option', { value: w.folder, textContent: t('Świat: {0}', w.name) })));
  select.value = [...select.options].some((o) => o.value === keep) ? keep : '';
}

/** What the newest run says about the profile, with the missing performance mods one click away. */
async function renderBenchTips(profileId: string, run: BenchmarkResult) {
  const profile = store.profiles.find((p) => p.id === profileId);
  if (!profile) return;
  const box = el('div', { className: 'bench-tips' });
  $('#bench-list').prepend(box);
  // the mod list asks Modrinth: tips without mods first, then again once it is known
  const draw = (plan: PerfPlanItem[] | null) => {
    const missing = plan ? plan.filter((p) => p.projectId && !p.installed).map((p) => p.slug) : profile.loader === 'vanilla' ? null : [];
    box.replaceChildren(el('h4', { textContent: t('Co poprawić') }), ...benchTips(run, missing).map((tip) => benchTipRow(profileId, tip, plan ?? [])));
  };
  draw(null);
  if (profile.loader === 'vanilla') return;
  const plan: PerfPlanItem[] | undefined = await api.perfPlan(profileId).catch(() => undefined);
  if (plan && profileId === editingId && box.isConnected) draw(plan);
}

function benchTipRow(profileId: string, tip: BenchTip, plan: PerfPlanItem[]): HTMLElement {
  const icon = tip.level === 'good' ? 'fa-circle-check' : tip.level === 'warn' ? 'fa-triangle-exclamation' : 'fa-circle-info';
  const items = (tip.mods ?? []).map((slug) => plan.find((p) => p.slug === slug && p.projectId && !p.installed)).filter((p): p is PerfPlanItem => !!p);
  const row = el('div', { className: `bench-tip ${tip.level}` }, el('i', { className: `fa-solid ${icon}` }),
    el('div', { className: 'grow' }, el('span', { textContent: t(tip.text, ...(tip.args ?? [])) })));
  if (items.length) {
    const install = el('button', { className: 'small' }, el('i', { className: 'fa-solid fa-download' }), t('Zainstaluj: {0}', items.map((p) => p.title).join(', ')));
    install.addEventListener('click', async () => {
      install.disabled = true;
      await guard(() => api.installPerf(profileId, items.map((p) => ({ projectId: p.projectId!, title: p.title }))));
      if (profileId === editingId) renderBenchmarks(profileId);
    });
    row.querySelector('.grow')!.append(install);
  }
  return row;
}

/**
 * A run from the profile card: on the SlashClient test scene (the mod opens its own world, the
 * same flight every time) or in the world picked next to the button.
 */
async function benchmarkFromProfile(profileId: string) {
  const profile = store.profiles.find((p) => p.id === profileId);
  if (!profile) return;
  const folder = $<HTMLSelectElement>('#bench-target').value;
  store.settings.selectedProfileId = profileId;
  renderPlay();
  if (folder) startGame(undefined, folder, true);
  else startGame(undefined, undefined, 'scene');
}

$('#bench-run').addEventListener('click', () => editingId && benchmarkFromProfile(editingId));
// the window the Benchmark runs in, remembered for the next runs (the Java comparison too)
$<HTMLSelectElement>('#bench-display').addEventListener('change', (e) => {
  const benchDisplay = (e.target as HTMLSelectElement).value as '' | 'fullscreen' | 'borderless';
  store.settings.benchDisplay = benchDisplay;
  void guard(() => api.saveSettings({ benchDisplay }));
});

api.on('benchmark:done', ({ profileId, result, before }: { profileId: string; result: BenchmarkResult; before?: BenchmarkResult }) => {
  const change = before && before.fps.avg > 0 ? ((result.fps.avg - before.fps.avg) / before.fps.avg) * 100 : undefined;
  toast(t(result.scene ? 'Scena testowa: średnio {0} FPS, 1% low {1} FPS' : 'Benchmark: średnio {0} FPS, 1% low {1} FPS', fmtFps(result.fps.avg), fmtFps(result.fps.low1)) + (change === undefined ? '' : ` (${change >= 0 ? '+' : ''}${change.toFixed(0)}%)`));
  if (profileId === editingId) {
    renderBenchmarks(profileId);
    renderBenchTarget(profileId);
  }
});

function loadProfileForm(profile: Profile) {
  loadedProfileId = profile.id;
  loadedVersion = versionKey(profile);
  profileUnsaved.clean();
  $<HTMLSelectElement>('#bench-display').value = store.settings.benchDisplay ?? '';
  renderBenchmarks(profile.id);
  void renderBenchTarget(profile.id);
  profileFiles.renderSnapshots(profile.id, $('#snapshot-list'));
  keyConflicts.open(profile.id, (store.runningProfiles ?? []).length > 0);
  void cloudCard.render(profile.id);
  void moveCard.render(profile);
  const form = $<HTMLFormElement>('#profile-form');
  for (const key of ['name', 'gameDir', 'jvmArgs', 'javaPath', 'memoryMb', 'width', 'height'] as const) {
    (form.elements.namedItem(key) as HTMLInputElement).value = String(profile[key]);
  }
  javaChoice.load(profile);
  renderVersionOptions(profile.versionId);
  renderIconChoices(profile);
  renderModpackBox(profile);
  fillSelect($<HTMLSelectElement>('#profile-account'), [
    { value: '', label: t('Wybrane na karcie Graj') },
    ...store.accounts.map((a) => ({ value: a.id, label: `${a.name}${a.type === 'offline' ? ' (offline)' : ''}` })),
  ], store.accounts.some((a) => a.id === profile.accountId) ? profile.accountId : '');
  (form.elements.namedItem('syncOptions') as HTMLInputElement).checked = profile.syncOptions ?? false;
  (form.elements.namedItem('sharedPacks') as HTMLInputElement).checked = profile.sharedPacks ?? false;
  renderSharedAccounts();
  (form.elements.namedItem('hud') as HTMLInputElement).checked = profile.hud ?? true;
  $<HTMLSelectElement>('#loader-select').value = profile.loader ?? 'vanilla';
  renderLoaderVersions(profile.loaderVersion ?? '');
  renderHudHint();
  $('#memory-value').textContent = `${profile.memoryMb} MB`;
  (form.elements.namedItem('jvmPreset') as HTMLSelectElement).value = profile.jvmPreset ?? 'default';
  fillPerfPreset(profile);
  // the slider goes up to what this computer has (leaving 2 GB), the hint suggests a value
  const slider = form.elements.namedItem('memoryMb') as HTMLInputElement;
  slider.max = String(Math.max(4096, Math.floor((store.systemMemoryMb - 2048) / 512) * 512));
  slider.value = String(profile.memoryMb);
  memoryRecommendation = undefined;
  renderMemoryHint(profile.memoryMb);
  api.recommendedMemory(profile.id).then((r: { mb: number; mods: number }) => {
    if (editingId !== profile.id) return;
    memoryRecommendation = r;
    renderMemoryHint(Number(slider.value));
  });
}

/** Fills the loader-version dropdown for the chosen loader and game version. */
let loaderRequest = 0;
async function renderLoaderVersions(selected: string) {
  const loader = $<HTMLSelectElement>('#loader-select').value;
  const select = $<HTMLSelectElement>('#loader-version-select');
  $('#loader-version-field').classList.toggle('hidden', loader === 'vanilla');
  // Quilt catches up with new game versions slowly: 26.4 is not there yet
  $('#loader-hint').classList.toggle('hidden', loader !== 'quilt' || !quiltLacks(resolvedVersion($<HTMLSelectElement>('#version-select').value)));
  if (loader === 'vanilla') return;
  const request = ++loaderRequest;
  fillSelect(select, [{ value: selected, label: selected || t('Najnowsza stabilna') }], selected);
  try {
    const list: { version: string; stable: boolean }[] = await api.loaderVersions(loader, $<HTMLSelectElement>('#version-select').value);
    if (request !== loaderRequest) return; // a newer choice replaced this one
    if (!list.length) {
      fillSelect(select, [{ value: selected, label: selected || t('Brak wsparcia dla tej wersji') }], selected);
      return;
    }
    // the profile's own version is there too, however old: saving the form must not change it to the newest
    const shown = list.filter((v, i) => i < 40 || v.version === selected);
    if (selected && !shown.some((v) => v.version === selected)) shown.push({ version: selected, stable: true });
    fillSelect(select, [
      { value: '', label: t('Najnowsza stabilna ({0})', (list.find((v) => v.stable) ?? list[0]).version) },
      ...shown.map((v) => ({ value: v.version, label: v.stable ? v.version : `${v.version} (beta)` })),
    ], selected);
  } catch (err) {
    if (request === loaderRequest) fillSelect(select, [{ value: selected, label: t('Błąd: {0}', errorText(err)) }], selected);
  }
}

function renderAccounts() {
  if (document.querySelector('#view-accounts.active')) renderSkin();
  const list = $('#account-list');
  list.replaceChildren(
    ...store.accounts.map((a) => {
      const current = a.id === (store.settings.selectedAccountId ?? store.accounts[0]?.id);
      const remove = el('button', { className: 'danger', textContent: 'Usuń' });
      remove.addEventListener('click', (e) => {
        e.stopPropagation();
        guard(() => api.deleteAccount(a.id));
      });
      const use = current
        ? el('span', { className: 'in-use' }, el('i', { className: 'fa-solid fa-check' }), t(' W użyciu'))
        : el('button', { className: 'use', textContent: t('Użyj') });
      const li = el('li', { className: current ? 'current' : 'switchable', title: current ? '' : t('Przełącz na to konto') },
        avatar(a), el('div', { className: 'grow' }, a.name, el('small', { textContent: a.uuid })),
        el('span', { className: `badge ${a.type}`, textContent: a.type === 'msa' ? 'Microsoft' : 'Offline' }), use, remove);
      if (!current) li.addEventListener('click', () => selectAccount(a.id));
      return li;
    }),
  );
  if (store.accounts.length === 0) list.append(el('li', { className: 'muted', textContent: 'Nie dodano jeszcze żadnego konta.' }));
}

function renderSettings() {
  if (settingsUnsaved.isDirty()) return;
  const form = $<HTMLFormElement>('#settings-form');
  fillSelect($<HTMLSelectElement>('#language-select'), LANGUAGES.map((l) => ({ value: l.code, label: l.name })), getLang());
  (form.elements.namedItem('closeOnLaunch') as HTMLInputElement).checked = store.settings.closeOnLaunch;
  (form.elements.namedItem('consoleWindow') as HTMLInputElement).checked = !!store.settings.consoleWindow;
  (form.elements.namedItem('reduceMotion') as HTMLInputElement).checked = !!store.settings.reduceMotion;
  (form.elements.namedItem('seasonalLook') as HTMLInputElement).checked = store.settings.seasonalLook !== false;
  renderSettingsThemeName();
  (form.elements.namedItem('launcherWindow') as HTMLSelectElement).value = store.settings.launcherWindow ?? '';
  (form.elements.namedItem('updateChannel') as HTMLSelectElement).value = store.settings.updateChannel ?? 'stable';
  showUpdateChannel();
  const memory = form.elements.namedItem('defaultMemoryMb') as HTMLInputElement;
  memory.max = String(Math.max(4096, Math.floor((store.systemMemoryMb - 2048) / 512) * 512));
  // (the same limit as each profile's own slider: some memory is left to the system)
  memory.value = String(store.settings.defaultMemoryMb ?? 4096);
  const autoMemory = form.elements.namedItem('autoMemory') as HTMLInputElement;
  autoMemory.checked = !!store.settings.autoMemory;
  showDefaultMemory();
  javaChoice.renderSettings();
  (form.elements.namedItem('discordEnabled') as HTMLInputElement).checked = store.settings.discordEnabled ?? true;
  (form.elements.namedItem('discordJoinButton') as HTMLInputElement).checked = store.settings.discordJoinButton ?? true;
  const notifications = form.elements.namedItem('systemNotifications') as HTMLInputElement;
  const sound = form.elements.namedItem('notificationSound') as HTMLInputElement;
  notifications.checked = store.settings.systemNotifications !== false;
  sound.checked = store.settings.notificationSound === true;
  (form.elements.namedItem('taskbarBadge') as HTMLInputElement).checked = store.settings.taskbarBadge !== false;
  // the sound only means something with the notifications on
  sound.disabled = !notifications.checked;
  notifications.onchange = () => (sound.disabled = !notifications.checked);
  $('#data-dir').textContent = store.dataDir;
  api.appVersion().then((v: string) => ($('#app-version').textContent = v));
  // a launcher run from the code or a beta: the logo with a DEV or BETA tag, told apart from the usual one at a glance
  api.launcherTag?.().then((tag: string) => {
    if (tag !== 'dev' && tag !== 'beta') return;
    logoTag = tag;
    plainLogo = `logo-${tag}.png`;
    for (const img of document.querySelectorAll<HTMLImageElement>('.brand-logo, .splash-logo')) if (img.getAttribute('src') === 'logo.png' || img.getAttribute('src') === 'logo-slash.webp') img.src = plainLogo;
    season.retag();
  }).catch(() => {});
}

// ---------- play ----------

const log = $('#log');

let logQuery = '';

/** Adds lines to the console at once: one page update and one scroll for a whole batch from a busy game. */
function appendLog(lines: string[]) {
  if (!lines.length) return;
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
  const part = document.createDocumentFragment();
  // Keep the DOM small during long sessions.
  for (const line of lines.slice(-2000)) {
    const level = lineLevel(line);
    const div = el('div', { className: `line${level ? ` lvl-${level}` : ''}`, textContent: line });
    if (logQuery && !line.toLowerCase().includes(logQuery)) div.classList.add('miss');
    part.append(div);
  }
  log.append(part);
  while (log.childElementCount > 2000) log.firstElementChild?.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}

const logText = () => [...log.children].map((l) => l.textContent).join('\n');

/** Each profile's game log (several games can run at once); the console shows the picked profile's. */
const logs = new Map<string, string[]>();
const pickedProfile = () => $<HTMLSelectElement>('#play-profile').value;
function logTo(profileId: string, added: string | string[]) {
  const batch = typeof added === 'string' ? [added] : added;
  const lines = logs.get(profileId) ?? [];
  lines.push(...batch);
  if (lines.length > 2000) lines.splice(0, lines.length - 2000);
  logs.set(profileId, lines);
  if (profileId === pickedProfile() && consoleView === 'live') {
    appendLog(batch);
    $('#log-empty').classList.add('hidden');
  }
}

/** What the console shows: the picked profile's game as it runs ('live'), or one of its saved sessions (its id). */
let consoleView = 'live';
type ConsoleSession = { id: string; start: number; end: number; code: number | null; crashed: boolean };

/** The session picker: "now" while the game runs, then the saved sessions, newest first. */
async function renderSessions() {
  const profileId = pickedProfile();
  const sessions: ConsoleSession[] = await api.consoleSessions(profileId).catch(() => []);
  if (profileId !== pickedProfile()) return;
  const live = selectedRunning() || launching;
  if (!live && consoleView === 'live') consoleView = sessions[0]?.id ?? 'live';
  if (consoleView !== 'live' && !sessions.some((s) => s.id === consoleView)) consoleView = live ? 'live' : sessions[0]?.id ?? 'live';
  const when = (s: ConsoleSession) => {
    const date = new Date(s.start).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `${date}${s.crashed ? ` · ${t('błąd')}` : ''}`;
  };
  const length = (s: ConsoleSession) => t('{0} min', String(Math.max(1, Math.round((s.end - s.start) / 60000))));
  const sel = $<HTMLSelectElement>('#log-session');
  sel.replaceChildren(
    ...(live ? [el('option', { value: 'live', textContent: t('Teraz') })] : []),
    ...sessions.map((s) => el('option', { value: s.id, textContent: when(s), title: length(s) })));
  sel.value = consoleView;
  sel.classList.toggle('hidden', !sel.options.length);
}

/** The lines of what the console shows now. */
async function renderConsole() {
  const profileId = pickedProfile();
  if (consoleView === 'live') {
    log.replaceChildren();
    appendLog(logs.get(profileId) ?? []);
  } else {
    // read first: the lines shown stay until the session's own replace them (no empty flash)
    const view = consoleView;
    const text: string = await api.consoleRead(profileId, view).catch(() => '');
    if (profileId !== pickedProfile() || view !== consoleView) return;
    log.replaceChildren();
    appendLog(text.split('\n').filter(Boolean));
    log.scrollTop = log.scrollHeight;
  }
  $('#log-empty').classList.toggle('hidden', log.childElementCount > 0 || consoleView === 'live');
}

type PlayTab = 'news' | 'launcher' | 'console';
/** The news tab last picked (Minecraft's or SlashClient's own), where the Play screen goes back to. */
let newsTab: 'news' | 'launcher' = (() => {
  try {
    return localStorage.getItem('slash.newsTab') === 'launcher' ? 'launcher' : 'news';
  } catch {
    return 'news';
  }
})();
let launcherNews: ReturnType<typeof createLauncherNews> | undefined;

/** Minecraft's news, the launcher's news or the console; the console is always there, with the running game or the saved sessions. */
async function setPlayTab(tab: PlayTab) {
  // the launcher's news only while the server has them
  if (tab === 'launcher' && document.querySelector('#play-tabs [data-tab="launcher"]')?.classList.contains('hidden')) tab = 'news';
  $('#news-wrap').classList.toggle('hidden', tab !== 'news');
  $('#launcher-news-wrap').classList.toggle('hidden', tab !== 'launcher');
  $('#log-wrap').classList.toggle('hidden', tab !== 'console');
  document.querySelectorAll<HTMLButtonElement>('#play-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'launcher') launcherNews?.shown();
  if (tab === 'console') {
    await renderSessions();
    await renderConsole();
  }
}
document.querySelectorAll<HTMLButtonElement>('#play-tabs button').forEach((b) => b.addEventListener('click', () => {
  const tab = b.dataset.tab as PlayTab;
  if (tab !== 'console') {
    newsTab = tab;
    try {
      localStorage.setItem('slash.newsTab', tab);
    } catch {
      // only a convenience
    }
  }
  void setPlayTab(tab);
}));
$('#log-session').addEventListener('change', () => {
  consoleView = $<HTMLSelectElement>('#log-session').value;
  void renderConsole();
});

/** After picking a profile: its running game's console, else the news. */
function showProfileLog() {
  $('#console-live').classList.toggle('hidden', !selectedRunning());
  consoleView = 'live';
  void setPlayTab(selectedRunning() ? 'console' : newsTab);
}

$('#log-search').addEventListener('input', () => {
  logQuery = $<HTMLInputElement>('#log-search').value.trim().toLowerCase();
  for (const line of log.children) line.classList.toggle('miss', Boolean(logQuery) && !(line.textContent ?? '').toLowerCase().includes(logQuery));
});
document.querySelectorAll<HTMLButtonElement>('#log-level button').forEach((b) =>
  b.addEventListener('click', () => {
    log.dataset.level = b.dataset.level;
    document.querySelectorAll('#log-level button').forEach((x) => x.classList.toggle('active', x === b));
  }));
// "Okno konsoli": the picked profile's game log in a window of its own
$('#log-window').addEventListener('click', () => void guard(() => api.openConsoleWindow(pickedProfile())));
$('#log-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(logText());
  toast(t('Skopiowano log'));
});
/** Sharing a log is public: asked first, in the launcher's own window. */
const askShareLog = () => ask(t('Udostępnić log publicznie?'), t('Udostępnij'), {
  okIcon: 'fa-share-nodes',
  detail: t('Log zostanie wysłany na serwer SlashClient (trzymany 90 dni), a link skopiowany do schowka. Każdy, kto dostanie link, zobaczy jego treść. Ścieżki z Twoją nazwą użytkownika i tokeny zostaną ukryte.'),
});
/** What a bug report sends, shown before it goes: the report itself is written on the site. */
function askBugReport(d: Record<string, string | undefined> & { mods?: string[] }, log: string): Promise<boolean> {
  const rows = ([['Launcher', d.launcher], ['Minecraft', [d.game, d.loader].filter(Boolean).join(', ')], [t('System'), d.os], [t('Procesor'), d.cpu],
    [t('Karta graficzna'), d.gpu], ['RAM', [d.ram, d.memory && t('dla gry {0}', d.memory)].filter(Boolean).join(', ')], ['Java', d.java], [t('Ekran'), d.screen],
    [t('Mody'), d.mods?.length ? `${d.mods.slice(0, 6).join(', ')}${d.mods.length > 6 ? ` +${d.mods.length - 6}` : ''}` : '']] as [string, string | undefined][]).filter(([, v]) => v);
  const list = document.createElement('dl');
  list.className = 'bug-details';
  for (const [name, value] of rows) {
    const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
    dt.textContent = name;
    dd.textContent = value!;
    list.append(dt, dd);
  }
  const note = (text: string) => {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = text;
    return p;
  };
  return confirmDialog({
    title: t('Zgłosić błąd?'), ok: t('Dalej na stronie'), okIcon: 'fa-bug',
    body: [note(t('Otworzy się strona SlashClient. Zaloguj się na niej i opisz, co się stało. Dane poniżej i log gry będą już czekać, a przed wysłaniem możesz je usunąć.')), list,
      ...(log.trim() ? [note(t('Log leży na serwerze 90 dni i zobaczy go każdy, kto ma link. Ścieżki z Twoją nazwą użytkownika i tokeny zostaną ukryte.'))] : [])],
  });
}
$('#log-share').addEventListener('click', () => busy($<HTMLButtonElement>('#log-share'), async () => {
  if (!(await askShareLog())) return;
  try {
    const url: string | undefined = await api.shareLog(logText());
    if (url) toast(t('Link do logu skopiowany: {0}', url));
  } catch (err) {
    toast(errorText(err), true);
  }
}));

const MB = 1024 * 1024;
const fmtMb = (bytes: number) => (bytes / MB).toLocaleString(locale(), { maximumFractionDigits: bytes < 10 * MB ? 1 : 0 });
function fmtSpeed(bps: number): string {
  if (bps >= MB) return `${(bps / MB).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

interface StageEvent { stage: string; done: number; total: number; bytes?: number; totalBytes?: number; speed?: number }

/** Launch progress goes to its own card, like installs: the Play bar stays uncluttered. */
const LAUNCH_CARD = 'launch';
function showStage(stage: StageEvent) {
  if (!taskCards.has(LAUNCH_CARD)) return;
  progressTaskCard({ id: LAUNCH_CARD, ...stage });
}

$('#play-profile').addEventListener('change', (e) => {
  store.settings.selectedProfileId = (e.target as HTMLSelectElement).value;
  api.saveSettings({ selectedProfileId: store.settings.selectedProfileId });
  // the profile's own account becomes the chosen one (Accounts tab and skin follow)
  const own = store.profiles.find((p) => p.id === store.settings.selectedProfileId)?.accountId;
  if (own && own !== store.settings.selectedAccountId && store.accounts.some((a) => a.id === own)) selectAccount(own);
  renderPlay();
  showProfileLog();
});
$('#play-account').addEventListener('change', (e) => selectAccount((e.target as HTMLSelectElement).value));

/** Makes an account the one used to play; the Play bar and the Accounts tab follow. */
function selectAccount(id: string) {
  store.settings.selectedAccountId = id;
  api.saveSettings({ selectedAccountId: id });
  chosenPreset = undefined;
  renderPlay();
  renderAccounts();
  renderLibrary();
}

function showView(name: string) {
  document.querySelector<HTMLButtonElement>(`.nav[data-view="${name}"]`)?.click();
}

/** Starts the selected profile with the selected account, optionally joining a server. */
async function startGame(server?: string, world?: string, benchmark: boolean | 'scene' = false) {
  if (launching) return;
  if (selectedRunning()) return toast(t('Ten profil już działa.'), true);
  // as picked now: the list may go back to another profile while the mods are checked (another game closing)
  const profileId = pickedProfile();
  const accountId = $<HTMLSelectElement>('#play-account').value;
  launching = true;
  if (!(await confirmModsOk(profileId))) {
    launching = false;
    return;
  }
  logs.set(profileId, []);
  consoleView = 'live';
  void setPlayTab('console');
  $('#console-live').classList.remove('hidden');
  $('#crash').classList.add('hidden');
  showView('play');
  renderPlay();
  const profile = store.profiles.find((p) => p.id === profileId);
  startTaskCard(LAUNCH_CARD, t(benchmark ? 'Benchmark: {0}' : 'Uruchamianie: {0}', profile?.name ?? 'Minecraft'), profile ? profileIconUrl(profile) : 'logo.png');
  try {
    await api.launch(profileId, accountId, server, world, benchmark);
    finishTaskCard({ id: LAUNCH_CARD, ok: true, message: t('Gra uruchomiona') }, 3500);
  } catch (err) {
    finishTaskCard({ id: LAUNCH_CARD, ok: false, message: errorText(err) });
    logTo(profileId, `[SlashClient] ${errorText(err)}`);
  } finally {
    launching = false;
    renderPlay();
  }
}

/** A Windows jump list click (recent profiles and servers): that profile picked and started, joining the server. */
function playFromJump(target: { profileId: string; server?: string; world?: string } | undefined) {
  if (!target) return;
  const profile = store.profiles.find((p) => p.id === target.profileId);
  if (!profile) return toast(t('Tego profilu już nie ma.'), true);
  if (launching) return;
  store.settings.selectedProfileId = profile.id;
  api.saveSettings({ selectedProfileId: profile.id });
  const own = profile.accountId;
  if (own && own !== store.settings.selectedAccountId && store.accounts.some((a) => a.id === own)) selectAccount(own);
  renderPlay();
  showView('play');
  if (selectedRunning()) return toast(t('Ten profil już działa.'), true);
  void startGame(target.server, target.world);
}
api.on('jump:play', (target: { profileId: string; server?: string }) => playFromJump(target));

/** A `slashclient://join` link (the website's /dolacz, from a Discord status): the usual "join a server" window. */
function joinFromLink(target: { server: string; version?: string } | undefined) {
  if (!target) return;
  showView('servers');
  const listed = servers.find((s) => s.ip.toLowerCase() === target.server.toLowerCase());
  openJoin(listed ?? {
    id: '', name: target.server, ip: target.server, description: '', motdHtml: [], motdClean: [], modes: [], versions: target.version ? [target.version] : [],
    votes: 0, online: true, playersOnline: 0, playersMax: 0, hasIcon: false, promoted: false, featured: false,
  });
}
api.on('link:join', joinFromLink);

// the game asks to play on another of the launcher's accounts: the player says yes here (bridge.ts), the
// question closes by itself as a no when the game stops waiting
const accountQuestions = new Map<string, () => void>();
api.on('account:ask', ({ id, name, type, seconds }: { id: string; name: string; type: string; seconds: number }) => {
  if (accountQuestions.has(id)) return;
  let answered = false;
  const reply = (yes: boolean) => {
    if (answered) return;
    answered = true;
    clearInterval(tick);
    accountQuestions.delete(id);
    close();
    void api.answerAccountSwitch(id, yes);
  };
  const left = el('p', { className: 'muted' });
  let remaining = seconds;
  const show = () => { left.textContent = t('Pytanie zamknie się samo za {0} s.', String(remaining)); };
  show();
  const tick = setInterval(() => { remaining = Math.max(0, remaining - 1); show(); }, 1000);
  const cancel = el('button', { type: 'button' }, t('Anuluj'));
  const ok = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-right-left' }), ' ', t('Przełącz'));
  cancel.addEventListener('click', () => reply(false));
  ok.addEventListener('click', () => reply(true));
  const close = modalWindow(t('Zmiana konta w grze'), [
    el('p', {}, t('Gra prosi o przełączenie na konto {0}.', '').replace(/\s*\.$/, ' '), el('strong', { textContent: name }),
      ' ', el('span', { className: 'muted', textContent: type === 'msa' ? '(Microsoft)' : t('(offline)') })),
    el('p', { className: 'muted', textContent: t('Launcher przekaże grze sesję tego konta. Zgódź się tylko wtedy, gdy to Ty wybrałeś je w menu kont w grze.') }),
    left,
  ], [cancel, ok], () => reply(false), 'confirm-box');
  accountQuestions.set(id, () => { answered = true; clearInterval(tick); close(); });
  // the window takes the keyboard from the game: a Space or Enter meant for it must not hand the account over
  cancel.focus();
});
api.on('account:askClose', (id: string) => { accountQuestions.get(id)?.(); accountQuestions.delete(id); });

$('#play-btn').addEventListener('click', () => (selectedRunning() ? void api.kill($<HTMLSelectElement>('#play-profile').value) : startGame()));

/** `missing`: the mods the loader said are missing, "Zainstaluj brakujące" gets them. */
interface CrashAnalysis { title: string; details: string[]; fix?: string; crashReport?: string; missing?: string[]; profileId: string }
/** The crash in the window: its buttons are about that profile, whichever one is picked or shown in the console by then. */
let crash: CrashAnalysis;
const crashLog = () => (logs.get(crash.profileId) ?? []).join('\n');

api.on('game:crash', (a: CrashAnalysis) => {
  $('#crash-title').textContent = a.title;
  $('#crash-details').replaceChildren(...a.details.map((d) => el('li', { textContent: d })));
  $('#crash-fix').textContent = a.fix ?? '';
  crash = a;
  $('#crash-report').classList.toggle('hidden', !a.crashReport);
  $('#crash-install').classList.toggle('hidden', !a.missing?.length);
  $('#crash').classList.remove('hidden');
  showView('play');
});
$('#crash-close').addEventListener('click', () => $('#crash').classList.add('hidden'));
$('#crash-report').addEventListener('click', () => api.revealFile(crash.crashReport!));
$('#crash-install').addEventListener('click', () => busy($<HTMLButtonElement>('#crash-install'), async () => {
  const ok = await installMissing(crash.profileId, crash.missing!);
  if (ok) $('#crash').classList.add('hidden');
}));
$('#crash-bug').addEventListener('click', () => busy($<HTMLButtonElement>('#crash-bug'), async () => {
  const { profileId } = crash;
  const log = crashLog();
  if (!(await askBugReport(await api.bugDetails(profileId).catch(() => ({})), log))) return;
  try {
    await api.reportBug(log, profileId);
  } catch (err) {
    toast(errorText(err), true);
  }
}));
$('#crash-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(crashLog());
  toast('Skopiowano log');
});

api.on('launch:stage', showStage);
api.on('game:logBatch', ({ profileId, lines }: { profileId: string; lines: string[] }) => logTo(profileId, lines));
// the first game download brings the textures for the 3D profile icons
api.on('game:exit', () => {
  if (!Object.keys(blockIcons).length) loadBlockIcons();
});
api.on('game:exit', ({ code, byUser, profileId }: { code: number | null; byUser: boolean; profileId: string }) => {
  if (profileId !== pickedProfile()) return;
  $('#console-live').classList.add('hidden');
  // a game that closed normally: back to the news last picked (its console stays in the Console tab's history);
  // after a crash the console stays, under the crash's explanation
  if ((code === 0 || byUser) && !$('#log-wrap').classList.contains('hidden') && consoleView === 'live') {
    setTimeout(() => {
      if (!selectedRunning() && profileId === pickedProfile()) void setPlayTab(newsTab);
    }, 1500);
  }
});
// the session just ended is saved: the picker lists it (and shows it in place of "now")
api.on('console:saved', ({ profileId }: { profileId: string }) => {
  if (profileId === pickedProfile() && !$('#log-wrap').classList.contains('hidden')) void renderSessions();
});
api.on('game:exit', ({ code, signal, byUser, profileId }: { code: number | null; signal: string | null; byUser: boolean; profileId: string }) => {
  if (code === 0 || byUser) return;
  // A signal without a user request means the OS killed the game (crash, code signature, out of memory).
  const reason = signal ? t('Gra została zabita przez system ({0})', signal) : t('Gra zakończyła się z kodem {0}', String(code));
  logTo(profileId, `[SlashClient] ${reason}.`);
  toast(t('{0}. Sprawdź logi.', reason), true);
});
// a link to a player's profile clicked in the launcher (main.ts): the profile in a window here
api.on('profile:open', (handle: string) => void openPlayerProfile({ api, toast, errorText, slots: SLOTS }, handle));
api.on('store', (s: PublicStore) => {
  store = s;
  render();
  season.apply();
});

// ---------- profiles ----------

const profileWizard = createProfileWizard({
  api, toast, errorText,
  store: () => store,
  created: (id) => {
    editingId = id;
    render();
  },
});
$('#profile-add').addEventListener('click', () => void profileWizard.open());

$('#show-snapshots').addEventListener('change', () => renderVersionOptions($<HTMLSelectElement>('#version-select').value));
$('#show-old').addEventListener('change', () => renderVersionOptions($<HTMLSelectElement>('#version-select').value));
$('#profile-form').addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement;
  if (target.name === 'memoryMb') {
    $('#memory-value').textContent = `${target.value} MB`;
    renderMemoryHint(Number(target.value));
  }
});

$('#profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  let current = store.profiles.find((p) => p.id === editingId);
  // a form filled with another profile must not be saved into this one
  if (!current || current.id !== loadedProfileId) return;
  const data = new FormData(e.target as HTMLFormElement);
  const str = (k: string) => String(data.get(k) ?? '').trim();
  const { id } = current;
  // its packs join the shared ones first: a copy that fails (a full disk) leaves the profile as it was
  let shared: { copied: number; kept: string[] } | undefined;
  if (data.get('sharedPacks') === 'on' && !current.sharedPacks) {
    shared = await profileUnsaved.saving(t('Kopiowanie paczek do wspólnego folderu…'), () => guard(() => api.sharePacks(id, str('gameDir'))));
    // as it is now: a big pack takes a while, and the profile may have changed or gone meanwhile
    current = store.profiles.find((p) => p.id === id);
    if (!shared || !current) return;
  }
  // a version changed in the background since the form was filled (a modpack update) is kept, not undone by an older form
  const versionMoved = versionKey(current) !== loadedVersion;
  const updated: Profile = {
    ...current,
    name: str('name') || 'Profil',
    versionId: versionMoved ? current.versionId : str('versionId'),
    loader: versionMoved ? current.loader : str('loader') as Profile['loader'],
    accountId: str('accountId') || undefined,
    syncOptions: data.get('syncOptions') === 'on',
    sharedPacks: data.get('sharedPacks') === 'on',
    hud: data.get('hud') === 'on',
    jvmPreset: str('jvmPreset') as Profile['jvmPreset'],
    perfPreset: isPerfPreset(str('perfPreset')) ? str('perfPreset') as PerfPreset : 'off',
    // the parts left unticked are the ones switched off
    perfOff: PERF_PARTS.filter((part) => !data.getAll('perfPart').includes(part)),
    loaderVersion: versionMoved ? current.loaderVersion : str('loaderVersion'),
    gameDir: str('gameDir'),
    jvmArgs: str('jvmArgs'),
    ...javaChoice.values(data),
    memoryMb: Number(str('memoryMb')),
    width: Number(str('width')) || 854,
    height: Number(str('height')) || 480,
  };
  if ((await guard(() => api.saveProfile(updated))) !== undefined) {
    profileUnsaved.clean();
    toast('Zapisano profil');
    if (shared?.kept.length) toast(t('We wspólnym folderze jest już inna paczka o tej nazwie, więc została tamta: {0}', shared.kept.join(', ')), true);
    // a preset picked with its mods: the performance mods this profile lacks, installed now
    const wasMods = partOn(current.perfPreset, current.perfOff, 'mods');
    if (!wasMods && partOn(updated.perfPreset, updated.perfOff, 'mods') && updated.loader !== 'vanilla') void installPresetMods(updated.id);
  }
});

/** "Tryb dla słabszych komputerów" in the profile's settings: the preset, its parts, and the one suggested for this computer. */
function fillPerfPreset(profile: Profile) {
  const form = $<HTMLFormElement>('#profile-form');
  const preset = profile.perfPreset ?? 'off';
  (form.elements.namedItem('perfPreset') as HTMLSelectElement).value = preset;
  for (const box of form.querySelectorAll<HTMLInputElement>('input[name="perfPart"]')) box.checked = !(profile.perfOff ?? []).includes(box.value as PerfPart);
  const suggested = suggestedPreset(store.systemMemoryMb, navigator.hardwareConcurrency || 0, store.platform ?? '', store.arch ?? '', store.board ?? '');
  $('#perf-suggest').textContent = suggested !== 'off' ? t('dla tego komputera polecamy: {0}', presetName(suggested)) : '';
  renderPerfParts();
}

/** The parts only with a preset on; the Raspberry Pi's graphics fix only with its own preset. */
function renderPerfParts() {
  const form = $<HTMLFormElement>('#profile-form');
  const preset = (form.elements.namedItem('perfPreset') as HTMLSelectElement).value;
  // what each preset does, in a sentence under the choice
  $('#perf-about').textContent = presetAbout(preset);
  $('#perf-about').classList.toggle('hidden', !presetAbout(preset));
  $('#perf-parts').classList.toggle('hidden', preset === 'off');
  form.querySelector<HTMLElement>('.perf-gl')!.classList.toggle('hidden', preset !== 'pi');
  form.querySelector<HTMLElement>('.perf-fps')!.classList.toggle('hidden', preset !== 'pi');
  $('#pi-info-open').classList.toggle('hidden', preset !== 'pi');
}
$<HTMLSelectElement>('#profile-form select[name="perfPreset"]').addEventListener('change', renderPerfParts);
// what we know about the game on the Pi (graphics, Sodium, server packs, the mouse over VNC), by its preset
$('#pi-info-open').addEventListener('click', showPiNotes);

/** The performance mods a preset brings (shared/perfmods: Sodium, Lithium…), those not there yet. */
async function installPresetMods(profileId: string) {
  // a plan that could not be made installs nothing, without a word
  await guard(() => installMissingPerf(api, profileId, api.perfPlan(profileId).catch(() => [])));
}

// deleting a profile: its own game folder (instances/<id>) may go to the system trash too; an imported one never
let deleting: string | undefined;
$('#profile-delete').addEventListener('click', async () => {
  if (!editingId) return;
  deleting = editingId;
  const profile = store.profiles.find((p) => p.id === deleting);
  $('#delete-name').textContent = profile ? `„${profile.name}”` : '';
  $<HTMLInputElement>('#delete-files').checked = false;
  $('#delete-files-row').classList.add('hidden');
  $('#delete-foreign').classList.add('hidden');
  $('#delete-shared').classList.add('hidden');
  $('#delete-size').textContent = '';
  $('#delete-modal').classList.remove('hidden');
  const info: { own: boolean; shared: boolean; exists: boolean; sizeBytes: number } | undefined = await guard(() => api.profileFolderInfo(deleting!));
  if (!info || deleting !== profile?.id) return;
  $('#delete-files-row').classList.toggle('hidden', !info.own || info.shared || !info.exists);
  $('#delete-shared').classList.toggle('hidden', !info.own || !info.shared || !info.exists);
  $('#delete-foreign').classList.toggle('hidden', info.own || !info.exists);
  if (info.exists) $('#delete-size').textContent = fmtSize(info.sizeBytes);
});
const closeDelete = () => {
  deleting = undefined;
  $('#delete-modal').classList.add('hidden');
};
$('#delete-close').addEventListener('click', closeDelete);
$('#delete-cancel').addEventListener('click', closeDelete);
$('#delete-modal').addEventListener('click', (e) => e.target === e.currentTarget && closeDelete());
$('#delete-go').addEventListener('click', () => {
  const id = deleting;
  if (!id) return;
  const trash = $<HTMLInputElement>('#delete-files').checked;
  closeDelete();
  guard(async () => {
    await api.deleteProfile(id, trash);
    if (trash) toast(t('Folder gry jest w koszu'));
    // the form now shows another profile: start from the top of the list
    $('#view-profiles').scrollTo({ top: 0, behavior: 'smooth' });
  });
});
$('#profile-folder').addEventListener('click', () => editingId && guard(() => api.openProfileDir(editingId!)));
$('#profile-mods').addEventListener('click', () => editingId && guard(() => api.openModsDir(editingId!)));
/** "Copy profile": with or without its worlds (they can be big), asked in the launcher's own window. */
function askDuplicate(name: string): Promise<boolean | undefined> {
  return new Promise((resolve) => {
    let answer: boolean | undefined;
    const pick = (worlds: boolean | undefined) => () => {
      answer = worlds;
      close();
    };
    const cancel = el('button', { type: 'button' }, t('Anuluj'));
    const withWorlds = el('button', { type: 'button' }, el('i', { className: 'fa-solid fa-earth-europe' }), ' ', t('Ze światami'));
    const without = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-copy' }), ' ', t('Bez światów'));
    cancel.addEventListener('click', pick(undefined));
    withWorlds.addEventListener('click', pick(true));
    without.addEventListener('click', pick(false));
    const close = modalWindow(t('Skopiować profil „{0}”?', name),
      [el('p', { className: 'muted', textContent: t('Mody, konfiguracja, paczki zasobów i ustawienia zostaną skopiowane. Światy mogą zajmować dużo miejsca.') })],
      [cancel, withWorlds, without], () => resolve(answer), 'confirm-box');
    without.focus();
  });
}

$('#profile-duplicate').addEventListener('click', async () => {
  if (!editingId) return;
  const source = store.profiles.find((p) => p.id === editingId);
  const worlds = await askDuplicate(source?.name ?? '');
  if (worlds === undefined) return;
  const id: string | undefined = await guard(() => api.duplicateProfile(editingId!, worlds));
  if (id) {
    editingId = id;
    renderProfiles();
  }
});

// ---------- exporting and importing a profile as one file (.mrpack) ----------

type PackPart = 'mods' | 'resourcepacks' | 'shaderpacks' | 'config' | 'options' | 'servers' | 'worlds' | 'settings';
const PACK_PARTS: { part: PackPart; icon: string; title: string; hint: string }[] = [
  { part: 'mods', icon: 'fa-puzzle-piece', title: 'Mody', hint: 'z Modrinth i CurseForge jako linki, pozostałe w pliku' },
  { part: 'resourcepacks', icon: 'fa-palette', title: 'Paczki zasobów', hint: 'tekstury i dźwięki' },
  { part: 'shaderpacks', icon: 'fa-sun', title: 'Shadery', hint: 'paczki shaderów' },
  { part: 'config', icon: 'fa-sliders', title: 'Konfiguracja modów', hint: 'folder config i skrypty' },
  { part: 'options', icon: 'fa-gamepad', title: 'Ustawienia gry', hint: 'grafika, dźwięk, sterowanie (options.txt)' },
  { part: 'servers', icon: 'fa-server', title: 'Lista serwerów', hint: 'servers.dat' },
  { part: 'worlds', icon: 'fa-earth-europe', title: 'Światy', hint: 'mogą zajmować dużo miejsca' },
  { part: 'settings', icon: 'fa-user-gear', title: 'Ustawienia profilu', hint: 'nazwa, ikona, pamięć RAM, flagi JVM, rozmiar okna' },
];

/** Checkbox rows for the parts of a pack; `counts` hides parts that have nothing and shows how many files each has. */
function packPartRows(list: HTMLElement, counts: Partial<Record<PackPart, number>>, chosen: Set<PackPart>, onChange: () => void) {
  const rows = PACK_PARTS.filter((p) => counts[p.part]).map((p): HTMLElement => {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = chosen.has(p.part);
    const row = document.createElement('label');
    row.className = `join-choice perf-choice${box.checked ? ' selected' : ''}`;
    box.addEventListener('change', () => {
      if (box.checked) chosen.add(p.part);
      else chosen.delete(p.part);
      row.classList.toggle('selected', box.checked);
      onChange();
    });
    row.append(box, el('i', { className: `fa-solid ${p.icon} pack-part-icon` }), el('div', { className: 'grow' }, t(p.title), el('small', { textContent: t(p.hint) })));
    if (p.part !== 'settings') row.append(el('span', { className: 'import-src', textContent: String(counts[p.part]) }));
    return row;
  });
  list.replaceChildren(...(rows.length ? rows : [el('p', { className: 'muted', textContent: t('Ten profil jest pusty: w pliku będzie tylko wersja gry i loader.') })]));
}

let exportingId: string | undefined;
const exportChosen = new Set<PackPart>();

$('#profile-export').addEventListener('click', async () => {
  if (!editingId) return;
  const id = editingId;
  exportingId = id;
  $('#export-parts').replaceChildren(...skeletons('project', 3));
  // nothing to save until it is known what there is: the choice is still the last exported profile's
  $<HTMLButtonElement>('#export-go').disabled = true;
  $('#export-modal').classList.remove('hidden');
  const counts: Record<PackPart, number> | undefined = await guard(() => api.exportPreview(id));
  // closed meanwhile, or opened for another profile
  if (exportingId !== id) return;
  if (!counts) return closeExport();
  // everything there is, but never the worlds unless the player asks
  exportChosen.clear();
  for (const p of PACK_PARTS) if (counts[p.part] && p.part !== 'worlds') exportChosen.add(p.part);
  const sync = () => ($<HTMLButtonElement>('#export-go').disabled = !exportChosen.size && Object.values(counts).some(Boolean));
  packPartRows($('#export-parts'), counts, exportChosen, sync);
  sync();
});
function closeExport() {
  exportingId = undefined;
  $('#export-modal').classList.add('hidden');
}
$('#export-go').addEventListener('click', () => {
  const id = exportingId;
  closeExport();
  if (id) guard(() => api.exportProfile(id, [...exportChosen]));
});
$('#export-cancel').addEventListener('click', closeExport);
$('#export-close').addEventListener('click', closeExport);
$('#export-modal').addEventListener('click', (e) => e.target === e.currentTarget && closeExport());

interface PackSummary {
  kind: 'mrpack' | 'curseforge';
  name: string;
  gameVersion: string;
  loader: Profile['loader'];
  loaderVersion: string;
  parts: Partial<Record<PackPart, number>>;
  linked: number;
  bundled: number;
  settings?: unknown;
  manual: number;
}
let pickedPack: { key: string; summary: PackSummary } | undefined;
const importParts = new Set<PackPart>();

/** What a pack holds and which parts to take, before importing it (from a file or from a code). */
function showPackImport(picked: NonNullable<typeof pickedPack>, from?: string) {
  pickedPack = picked;
  const s = picked.summary;
  const loader = LOADER_NAMES[s.loader];
  $('#pack-import-meta').textContent = [
    `Minecraft ${s.gameVersion}`, loader ? `${loader} ${s.loaderVersion}`.trim() : '',
    s.kind === 'curseforge' ? t('modpack CurseForge') : s.settings ? t('profil SlashClient') : t('modpack Modrinth'),
  ].filter(Boolean).join(' · ');
  $<HTMLInputElement>('#pack-import-name').value = s.name;
  importParts.clear();
  for (const p of PACK_PARTS) if (s.parts[p.part]) importParts.add(p.part);
  const notes = [
    s.linked ? t('Do pobrania z Modrinth i CurseForge: {0}.', s.linked) : '',
    s.manual ? t('Do pobrania ręcznie z CurseForge: {0} (lista pojawi się w zakładce Mody).', s.manual) : '',
    from ?? '',
  ];
  if (s.kind === 'curseforge') {
    // a CurseForge zip installs whole, the way its author made it
    $('#pack-import-parts').replaceChildren();
    notes.push(t('Modpack CurseForge instaluje się w całości.'));
  } else packPartRows($('#pack-import-parts'), s.parts, importParts, () => {});
  $('#pack-import-note').textContent = notes.filter(Boolean).join(' ');
  $('#pack-import-modal').classList.remove('hidden');
  $<HTMLInputElement>('#pack-import-name').focus();
}
// a file or a code: see profileShare.ts
$('#profile-import').addEventListener('click', () => {
  $<HTMLInputElement>('#pack-source-code').value = '';
  $('#pack-source-modal').classList.remove('hidden');
  $<HTMLInputElement>('#pack-source-code').focus();
});
function closePackImport() {
  $('#pack-import-modal').classList.add('hidden');
  pickedPack = undefined;
}
$('#pack-import-go').addEventListener('click', async () => {
  const picked = pickedPack;
  if (!picked) return;
  const name = $<HTMLInputElement>('#pack-import-name').value.trim();
  const parts = [...importParts];
  closePackImport();
  const id: string | undefined = await guard(() => api.importProfilePack(picked.key, { name, parts }));
  if (id) {
    editingId = id;
    renderProfiles();
    offerManual(id);
  }
});
$('#pack-import-cancel').addEventListener('click', closePackImport);
$('#pack-import-close').addEventListener('click', closePackImport);
$('#pack-import-modal').addEventListener('click', (e) => e.target === e.currentTarget && closePackImport());

initProfileSharing({ api, $, el, guard, toast, skeletons, packPartRows, showPackImport, editing: () => editingId });
// profiles on the account and moving to another Minecraft version: see cloudProfiles.ts and versionMove.ts
/**
 * Under "Wspólne ustawienia gry": with two or more Minecraft accounts, the ones whose games keep shared
 * settings of their own (for every profile; the others share one set). Shown while sharing is ticked.
 */
function renderSharedAccounts() {
  const box = $('#shared-accounts');
  const on = ($<HTMLFormElement>('#profile-form').elements.namedItem('syncOptions') as HTMLInputElement).checked;
  const accounts = store.accounts;
  box.classList.toggle('hidden', !on || accounts.length < 2);
  if (!on || accounts.length < 2) return box.replaceChildren();
  const own = new Set(store.settings.sharedPerAccount ?? []);
  const checks = accounts.map((a) => {
    // built by hand: el('input', …) makes the TypeScript checker give up on the props union
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = own.has(a.id);
    input.addEventListener('change', async () => {
      const picked = accounts.filter((_, i) => checks[i].checked).map((x) => x.id);
      store.settings.sharedPerAccount = picked;
      await guard(() => api.saveSettings({ sharedPerAccount: picked }));
    });
    const label = document.createElement('label');
    label.className = 'check';
    label.append(input, el('span', { textContent: a.name }));
    return input;
  });
  box.replaceChildren(el('span', { className: 'muted', textContent: t('Osobne ustawienia dla kont:') }), ...checks.map((c) => c.parentElement!),
    el('small', { className: 'muted', textContent: t('Zaznaczone konta mają własny zestaw we wszystkich profilach, pozostałe dzielą jeden.') }));
}

const cloudCard = initCloudProfiles({
  api, $, guard, toast, busy, editing: () => editingId,
  profileName: (id) => store.profiles.find((p) => p.id === id)?.name,
  openProfile: (id) => {
    openProfilePane('settings', id);
    renderProfiles();
  },
});
// the profile's Java (and its comparison in the benchmark), the default one in Settings
const javaChoice = initJavaChoice({
  api, $, toast, errorText, editing: () => editingId,
  profile: (id) => store.profiles.find((p) => p.id === id),
  hudRuns: (p) => p.hud !== false && hudRuns(p.loader, resolvedVersion(p.versionId), p.loaderVersion ?? '', store.hudVersions ?? NO_HUD),
  defaultVendor: () => store.settings.javaVendor,
  noMojangJava: () => store.platform === 'linux' && store.arch === 'arm64',
  accountId: () => $<HTMLSelectElement>('#play-account').value,
  running: (id) => (store.runningProfiles ?? []).includes(id),
  startCard: (title) => {
    const profile = store.profiles.find((p) => p.id === editingId);
    startTaskCard(LAUNCH_CARD, title, profile ? profileIconUrl(profile) : 'logo.png');
  },
  finishCard: (ok, message) => finishTaskCard({ id: LAUNCH_CARD, ok, message }, ok ? 8000 : undefined),
});
const moveCard = initVersionMove({ api, $, guard, toast, busy, editing: () => editingId, versions: () => versions, resolve: resolvedVersion, projectIcon });

$('#loader-select').addEventListener('change', () => renderLoaderVersions(''));
$('#version-select').addEventListener('change', () => renderLoaderVersions(''));

// ---------- accounts ----------

$('#offline-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = (e.target as HTMLFormElement).elements.namedItem('nick') as HTMLInputElement;
  await guard(async () => {
    await api.addOfflineAccount(input.value);
    input.value = '';
    toast('Dodano konto offline');
  });
});

$('#ms-login').addEventListener('click', async () => {
  const btn = $<HTMLButtonElement>('#ms-login');
  btn.disabled = true;
  btn.prepend(el('span', { className: 'spinner' }));
  try {
    const name = await api.loginMicrosoft();
    toast(t('Zalogowano jako {0}', name));
  } catch (err) {
    toast(errorText(err), true);
  } finally {
    btn.querySelector('.spinner')?.remove();
    btn.disabled = false;
    $('#ms-code').classList.add('hidden');
  }
});
$('#ms-cancel').addEventListener('click', () => api.cancelLogin());
$('#ms-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('#ms-user-code').textContent ?? '');
  $('#ms-copy').replaceChildren(el('i', { className: 'fa-solid fa-check' }), t(' Skopiowano'));
  setTimeout(() => $('#ms-copy').replaceChildren(el('i', { className: 'fa-regular fa-copy' }), t(' Kopiuj ponownie')), 1500);
});
api.on('login:code', ({ userCode, url, copied }: { userCode: string; url: string; copied?: boolean }) => {
  $('#ms-user-code').textContent = userCode;
  $('#ms-copied').classList.toggle('hidden', !copied);
  Object.assign($<HTMLAnchorElement>('#ms-url'), { href: url, textContent: url.replace(/^https:\/\/(www\.)?/, '') });
  // on a Mac it is Cmd+V
  document.querySelector('.ms-paste-key')!.textContent = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl';
  $('#ms-code').classList.remove('hidden');
  $('#ms-code').scrollIntoView({ block: 'nearest' });
  if (copied) toast(t('Kod {0} jest w schowku – wklej go na stronie Microsoftu.', userCode));
});

// ---------- settings ----------

/** The new profiles' memory: the slider, or "recommended" (the slider locked) with "use recommended" on. */
function showDefaultMemory() {
  const form = $<HTMLFormElement>('#settings-form');
  const memory = form.elements.namedItem('defaultMemoryMb') as HTMLInputElement;
  const auto = (form.elements.namedItem('autoMemory') as HTMLInputElement).checked;
  memory.disabled = auto;
  $('#default-memory-value').textContent = auto ? t('zalecana') : `${memory.value} MB`;
}
$('#settings-form').addEventListener('input', (e) => {
  const target = e.target as HTMLInputElement;
  if (target.name === 'defaultMemoryMb' || target.name === 'autoMemory') showDefaultMemory();
});
// fewer animations: at once too, without "Zapisz"
$<HTMLInputElement>('#settings-form input[name="reduceMotion"]').addEventListener('change', async (e) => {
  const reduceMotion = (e.target as HTMLInputElement).checked;
  await guard(() => api.saveSettings({ reduceMotion }));
  store.settings.reduceMotion = reduceMotion;
  applyMotion();
});
// the seasonal look: at once too
// ---------- the launcher's themes (themes.ts) ----------

/** A theme's tile: its colours as a little picture of the page, and its name. */
function themeTile(theme: Theme, picked: boolean, onPick: () => void, extra?: Node) {
  const swatch = el('span', { className: 'theme-swatch' });
  swatch.style.background = `radial-gradient(circle at 25% 25%, ${theme.orbs[0]}, transparent 60%), radial-gradient(circle at 80% 85%, ${theme.orbs[1]}, transparent 60%), ${theme.bg ?? '#0a0d14'}`;
  const dot = el('span', { className: 'theme-dot' });
  dot.style.background = theme.accent;
  // the own colour's field takes the dot's place: every tile keeps the same size
  swatch.append(extra ?? dot);
  const b = el('button', { type: 'button', className: `theme-tile${picked ? ' active' : ''}`, title: t(theme.name) }, swatch, el('span', { className: 'theme-name', textContent: t(theme.name) }));
  b.addEventListener('click', onPick);
  return b;
}

/** Puts on a theme and keeps it: the page changes at once, the setting is saved right away. */
async function pickTheme(theme: string, themeAccent?: string) {
  currentTheme = applyTheme(theme, themeAccent ?? store.settings.themeAccent);
  store.settings.theme = theme;
  if (themeAccent) store.settings.themeAccent = themeAccent;
  // a seasonal look picked by hand covers the theme's colours: picking a theme goes back to the date's look
  const seasonTheme = store.settings.seasonTheme ? '' : undefined;
  if (seasonTheme !== undefined) {
    store.settings.seasonTheme = seasonTheme;
    season.apply();
  }
  wakeStars();
  renderThemes();
  renderSettingsThemeName();
  await guard(() => api.saveSettings({ theme, ...(themeAccent ? { themeAccent } : {}), ...(seasonTheme !== undefined ? { seasonTheme } : {}) }));
}

/** The seasonal looks as theme tiles (their names and colours; the looks themselves are in season.ts). */
const SEASON_TILES: Record<SeasonId, Theme> = {
  halloween: { id: 'halloween', name: 'Halloween', accent: '#f97316', orbs: ['#ea580c', '#7c3aed', '#fb923c'], bg: '#110a08', stars: '253, 186, 116' },
  independence: { id: 'independence', name: 'Święto Niepodległości', accent: '#dc2626', orbs: ['#f8fafc', '#dc2626', '#ef4444'], bg: '#120a0b', stars: '254, 202, 202' },
  christmas: { id: 'christmas', name: 'Święta', accent: '#16a34a', orbs: ['#dc2626', '#16a34a', '#facc15'], bg: '#08110b', stars: '241, 245, 249' },
  newyear: { id: 'newyear', name: 'Nowy Rok', accent: '#facc15', orbs: ['#1e3a8a', '#facc15', '#312e81'], bg: '#070b1a', stars: '254, 240, 138' },
};

/** The seasonal look picked by hand, if the admin allows picking (an older server says nothing of it: allowed); null for the date's. */
function pickedSeason(): SeasonId | null | undefined {
  if (!store?.settings) return undefined;
  const id = store.settings.seasonTheme as SeasonId | undefined;
  return id && SEASONS.includes(id) && featureOn('seasonal') && featureOn('seasonalPick') ? id : null;
}

/** Puts on a seasonal look by hand ('' = back to the date's), at once, and keeps it. */
async function pickSeason(seasonTheme: SeasonId | '') {
  store.settings.seasonTheme = seasonTheme;
  season.apply();
  wakeStars();
  renderThemes();
  await guard(() => api.saveSettings({ seasonTheme }));
}

/** The picked theme's name on the Settings button. */
function renderSettingsThemeName() {
  $('#settings-theme-name').textContent = t(themeOf(store.settings.theme, store.settings.themeAccent).name);
}

/** The tiles of the open theme window (none open: nothing to draw), and its seasonal looks' section. */
let themeGrid: HTMLElement | undefined;
let seasonGrid: HTMLElement | undefined;
let seasonSection: HTMLElement | undefined;

/** "Motyw": the themes in a window, from the button next to the Shop (or in Settings). */
function openThemes() {
  if (themeGrid?.isConnected) return;
  themeGrid = el('div', { className: 'theme-grid' });
  seasonGrid = el('div', { className: 'theme-grid' });
  seasonSection = el('div', { className: 'theme-seasons' }, el('div', { className: 'theme-section', textContent: t('Motywy eventowe') }), seasonGrid,
    el('span', { className: 'hint', textContent: t('Wygląd świąt i wydarzeń w dowolny dzień. „Według daty” wraca do zwykłego: sam włącza się w ich dniach.') }));
  renderThemes();
  modalWindow(t('Motyw'), [themeGrid, el('span', { className: 'hint', textContent: t('Motyw zmienia się od razu. W czasie świąt launcher może mieć świąteczny wygląd – wyłączysz go w Ustawieniach.') }), seasonSection], [], () => (themeGrid = undefined), 'theme-modal');
}
$('#top-theme').addEventListener('click', openThemes);
$('#settings-theme').addEventListener('click', openThemes);

function renderThemes() {
  if (!themeGrid) return;
  const picked = themeOf(store.settings.theme, store.settings.themeAccent).id;
  const own = themeOf(CUSTOM, store.settings.themeAccent);
  // "Własny": the colour field picks the accent, the tile puts it on
  const color: HTMLInputElement = document.createElement('input');
  color.type = 'color';
  color.className = 'theme-color';
  color.title = t('Wybierz kolor');
  color.value = own.accent;
  color.addEventListener('click', (e) => e.stopPropagation());
  color.addEventListener('input', () => {
    currentTheme = applyTheme(CUSTOM, color.value);
    wakeStars();
  });
  color.addEventListener('change', () => void pickTheme(CUSTOM, color.value));
  themeGrid.replaceChildren(
    ...THEMES.map((theme) => themeTile(theme, theme.id === picked, () => void pickTheme(theme.id))),
    themeTile(own, picked === CUSTOM, () => void pickTheme(CUSTOM, own.accent), color),
  );
  // the seasonal looks by hand: not when the admin switched the looks or the picking off
  const pickable = featureOn('seasonal') && featureOn('seasonalPick');
  seasonSection?.toggleAttribute('hidden', !pickable);
  const pickedNow = pickedSeason() ?? null;
  const byDate: Theme = { ...themeOf(store.settings.theme, store.settings.themeAccent), id: 'date', name: 'Według daty' };
  seasonGrid?.replaceChildren(
    themeTile(byDate, !pickedNow, () => void pickSeason('')),
    ...SEASONS.map((id) => themeTile(SEASON_TILES[id], pickedNow === id, () => void pickSeason(id))),
  );
}

$<HTMLInputElement>('#settings-form input[name="seasonalLook"]').addEventListener('change', async (e) => {
  const seasonalLook = (e.target as HTMLInputElement).checked;
  await guard(() => api.saveSettings({ seasonalLook }));
  store.settings.seasonalLook = seasonalLook;
  season.apply();
});
// the window's size takes effect (and is kept) as soon as it is picked, without "Zapisz"
$<HTMLSelectElement>('#settings-form select[name="launcherWindow"]').addEventListener('change', async (e) => {
  const launcherWindow = (e.target as HTMLSelectElement).value;
  await guard(() => api.saveSettings({ launcherWindow }));
  store.settings.launcherWindow = launcherWindow;
});
$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const saved = await guard(() =>
    api.saveSettings({
      closeOnLaunch: (form.elements.namedItem('closeOnLaunch') as HTMLInputElement).checked,
      consoleWindow: (form.elements.namedItem('consoleWindow') as HTMLInputElement).checked,
      launcherWindow: (form.elements.namedItem('launcherWindow') as HTMLSelectElement).value,
      defaultMemoryMb: Number((form.elements.namedItem('defaultMemoryMb') as HTMLInputElement).value),
      autoMemory: (form.elements.namedItem('autoMemory') as HTMLInputElement).checked,
      javaVendor: javaChoice.settingsValue(),
      discordEnabled: (form.elements.namedItem('discordEnabled') as HTMLInputElement).checked,
      discordJoinButton: (form.elements.namedItem('discordJoinButton') as HTMLInputElement).checked,
      systemNotifications: (form.elements.namedItem('systemNotifications') as HTMLInputElement).checked,
      notificationSound: (form.elements.namedItem('notificationSound') as HTMLInputElement).checked,
      taskbarBadge: (form.elements.namedItem('taskbarBadge') as HTMLInputElement).checked,
      language: $<HTMLSelectElement>('#language-select').value,
      updateChannel: (form.elements.namedItem('updateChannel') as HTMLSelectElement).value === 'beta' ? 'beta' : 'stable',
    }).then(() => true),
  );
  // the error is on screen, the changes stay in the form to try again
  if (!saved) return;
  settingsUnsaved.clean();
  // the number on the icon shown or taken away at once
  pushIconBadge(true);
  toast('Zapisano ustawienia');
  store = await api.getStore();
  friends.init();
});

// ---------- friends ----------

/**
 * The Friends tab's red number (unread messages, invites) on the launcher's icon too, as Discord has it: a red dot
 * with the number over the taskbar's icon on Windows (drawn here), the Dock's badge on macOS. Sent when it changes.
 */
let iconBadgeSent = -1;
function pushIconBadge(force = false) {
  const badge = document.getElementById('friends-badge');
  if (!badge) return;
  const label = badge.classList.contains('hidden') ? '' : (badge.textContent ?? '').trim();
  const n = Number.parseInt(label, 10) || 0;
  if (n === iconBadgeSent && !force) return;
  iconBadgeSent = n;
  void api.setWindowBadge?.(n, n ? iconBadgePicture(label) : null)?.catch?.(() => undefined);
}

/** The red dot with the number, as a PNG small enough for the taskbar's corner (Windows draws it at 16 px). */
function iconBadgePicture(label: string): string {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ef4444';
  x.beginPath();
  x.arc(16, 16, 16, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#ffffff';
  x.font = `bold ${label.length > 2 ? 13 : label.length > 1 ? 18 : 22}px "Segoe UI", system-ui, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(label, 16, 17);
  return c.toDataURL('image/png');
}

const friends = createFriends($('#friends-root'), $('#friends-badge'), {
  api,
  toast,
  errorText,
  // the cape choice in Accounts unlocks (or locks) with the SlashClient account
  accountChanged: () => {
    // drawn now only when Accounts is open; opening it reads the new account's cosmetics anyway
    cosmeticsKept = undefined;
    if (document.querySelector('#view-accounts.active')) void renderSlashCapes();
    // "Zaktualizowaliśmy regulamin": important changes not seen yet, once
    void checkLegalNotices(api, toast);
  },
  hasMinecraft: () => store.accounts.some((a) => a.type === 'msa'),
  showAchievements: (id, name) => achievements.showFriend(id, name),
  showProfile: (handle) => void openPlayerProfile({ api, toast, errorText, slots: SLOTS }, handle),
  gameRunning: () => (store.runningProfiles ?? []).length > 0,
  // a friend's server is not on the list: the join window gets what we know about it
  inviteTarget: async () => {
    // on a server now: that one; otherwise the server the chosen profile played last
    const now: { kind: string; server?: string; version?: string } | undefined = await api.socialActivity();
    if (now?.kind === 'server' && now.server) return { server: now.server, version: now.version?.split(' · ')[0] };
    const profile = store.profiles.find((p) => p.id === store.settings.selectedProfileId);
    if (profile?.lastTarget?.kind === 'server') return { server: profile.lastTarget.address, version: resolvedVersion(profile.versionId) };
    return undefined;
  },
  join: (address, version) => openJoin({
    id: '', name: address, ip: address, description: '', motdHtml: [], motdClean: [], modes: [], versions: version ? [version] : [],
    votes: 0, online: true, playersOnline: 0, playersMax: 0, hasIcon: false, promoted: false, featured: false,
  }),
});
new MutationObserver(() => pushIconBadge()).observe($('#friends-badge'), { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });
document.querySelector('.nav[data-view="friends"]')?.addEventListener('click', () => friends.show());

// ---------- achievements ----------

// inviting friends: the "Zaproś" tab in Achievements and the question after signing in (referrals.ts)
const invites = createReferrals({
  api, toast, errorText,
  picture: (slot, id) => cosmeticPicture(slot as Slot, id),
  skipped: (account) => (store.settings.referralPromptSkipped ?? []).includes(account),
  skip: (account) => {
    store.settings.referralPromptSkipped = [...(store.settings.referralPromptSkipped ?? []), account];
    void api.saveSettings({ referralPromptSkipped: store.settings.referralPromptSkipped }).catch(() => undefined);
  },
});
/** The balance at the top of the window: shown while signed in to a server with sparks, and lit up when it changes. */
let topSparks: number | undefined;
function showTopSparks(n: number | undefined) {
  const pill = $('#top-sparks');
  pill.classList.toggle('hidden', n === undefined);
  if (n === undefined) return;
  $('#top-sparks-value').textContent = n.toLocaleString(locale());
  pill.title = t('Twoje {0}: {1}. Otwórz sklep', currencyName(), sparks(n));
  if (topSparks !== undefined && topSparks !== n) {
    pill.classList.remove('changed');
    void pill.offsetWidth;
    pill.classList.add('changed');
  }
  topSparks = n;
}
/**
 * Keeps the balance left of the window's buttons (minimise, maximise, close) on Windows and Linux: the
 * overlay says where they start; before it does, or when it is off, a gap as wide as the three buttons.
 * On macOS the buttons are on the left, so the pill sits at the right edge.
 */
const controlsOverlay = (navigator as Navigator & { windowControlsOverlay?: EventTarget & { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay;
function placeTopSparks() {
  const mac = navigator.platform.startsWith('Mac');
  const area = controlsOverlay?.visible ? controlsOverlay.getTitlebarAreaRect() : undefined;
  const right = mac ? 8 : area && area.width > 0 ? Math.max(8, innerWidth - (area.x + area.width) + 8) : 146;
  document.documentElement.style.setProperty('--top-sparks-right', `${right}px`);
}
controlsOverlay?.addEventListener('geometrychange', placeTopSparks);
addEventListener('resize', placeTopSparks);
placeTopSparks();
/** The sets for the Shop view: the account's own (not one character's), worn in one request like in the cosmetics menu. */
async function shopSets(redraw: () => void): Promise<Node[]> {
  const { me, catalog, walletBalance, sets } = await readCosmetics();
  if (!sets?.length) return [];
  const worn: Partial<Record<Slot, string>> = { ...me?.loadout, cape: me?.cape ?? '' };
  return renderSets({
    sets: sets.filter((s) => Object.entries(s.parts).some(([slot, id]) => catalog.some((c) => c.id === id && c.slot === slot))),
    catalog, worn, signedIn: !!me,
    picture: (item) => cosmeticPicture(item.slot, item.id),
    sparks, rankName: (rank) => RANK_NAMES[rank] ?? rank,
    wear: async (set, body, owned, all) => {
      const res = await guard(() => api.socialApi('POST', '/v1/me', body));
      if (!res) return;
      toast(t('Zestaw {0}: założone {1} z {2}.', getLang() === 'en' ? set.nameEn : set.name, owned, all));
      redraw();
      void renderWorn(res);
    },
    buy: async (item) => {
      if ((await buyWithConfirm(item, walletBalance ?? achievements.balance(), { api, toast, errorText }, cosmeticPicture(item.slot, item.id))) === undefined) return;
      redraw();
      renderSlashCapes();
    },
    // no figure here: the cosmetics menu (Accounts) is where sets are tried on
    tryOn: () => undefined,
  });
}
const achievements = createAchievements($('#achievements-root'), {
  api, toast, errorText, invites, onBalance: showTopSparks, shopRoot: $('#shop-root'), sets: shopSets,
  // the shop shows the cosmetics as the cosmetics menu does
  picture: (slot, id) => cosmeticPicture(slot as Slot, id),
  slotName: (slot) => t(SLOTS.find(([s]) => s === slot)?.[1] ?? slot),
});
document.querySelector('.nav[data-view="achievements"]')?.addEventListener('click', () => achievements.show());
/**
 * The Shop view: not in the menu itself, opened from the balance at the top or the cosmetics menu; "Konta"
 * stays lit, as that is where the cosmetics bought here are worn (and the way back to them).
 */
function openShop(which: 'shop' | 'sets' = 'shop') {
  document.querySelectorAll<HTMLElement>('.nav').forEach((b) => b.classList.toggle('active', b.dataset.view === 'accounts'));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-shop'));
  updateSkinRendering();
  achievements.showShop(which);
}
$('#top-sparks').addEventListener('click', () => openShop());
// recommending SlashClient is also a button in Friends (only in Achievements nobody looked for it), named
// so it is not taken for a friend request: a window with the code, the link and the friends who joined;
// shown only when the server has invites
const inviteBtn = $('#friends-invite-btn');
inviteBtn.addEventListener('click', async () => {
  const pane = el('div', { className: 'ach-root' });
  const draw = async () => {
    const res = await invites.load().catch(() => undefined);
    if (!res) return void close();
    pane.replaceChildren(...invites.render(res, () => void draw()));
  };
  const close = modalWindow(t('Poleć SlashClient'), [pane], [], undefined, 'ref-share-modal');
  await draw();
});
invites.onChange(() => inviteBtn.classList.toggle('hidden', !invites.available()));

// ---------- servers (lista.slash3rss.dev) ----------

interface ListedServer {
  id: string; name: string; ip: string; description: string; motdHtml: string[]; motdClean: string[];
  modes: string[]; versions: string[]; votes: number; online: boolean; playersOnline: number; playersMax: number;
  hasIcon: boolean; promoted: boolean; featured: boolean; website?: string; discord?: string;
}
interface MotdSegment { text: string; color?: string; bold?: boolean; italic?: boolean }
interface PingResult { latency: number; version: string; playersOnline: number; playersMax: number; motd: MotdSegment[][]; favicon?: string }

const LIST_API = 'https://api.slash3rss.dev';
const PAGE = 30;
let servers: ListedServer[] = [];
let serverSort = 'votes';
let shown = PAGE;
const pings = new Map<string, { at: number; result?: PingResult; error?: string }>();

/**
 * Turns the API's MOTD HTML into plain segments. DOMParser builds an inert
 * document (no scripts run), and only text plus colour/bold/italic are kept.
 */
/** A colour from the server list's MOTD markup, only in the forms it uses. */
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i;

function motdFromHtml(html: string): MotdSegment[] {
  // The page's CSP blocks style attributes even in a parsed document (and logs every one),
  // so they are renamed before parsing and read as plain text.
  const doc = new DOMParser().parseFromString(`<div>${html.replace(/\sstyle=/gi, ' data-style=')}</div>`, 'text/html');
  const out: MotdSegment[] = [];
  doc.body.querySelectorAll('span').forEach((span) => {
    if (span.querySelector('span')) return;
    const style = span.getAttribute('data-style') ?? '';
    const prop = (name: string) => new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i').exec(style)?.[1].trim().toLowerCase();
    const color = prop('color');
    out.push({ text: span.textContent ?? '', color: color && SAFE_COLOR.test(color) ? color : undefined, bold: prop('font-weight') === 'bold', italic: prop('font-style') === 'italic' });
  });
  return out.length ? out : [{ text: doc.body.textContent ?? '' }];
}

function renderMotd(lines: MotdSegment[][]) {
  return el('div', { className: 'motd' }, ...lines.map((line) =>
    el('div', {}, ...(line.length ? line : [{ text: ' ' }]).map((seg) => {
      const span = el('span', { textContent: seg.text });
      if (seg.color) span.style.color = seg.color;
      if (seg.bold) span.style.fontWeight = '700';
      if (seg.italic) span.style.fontStyle = 'italic';
      return span;
    }))));
}

function pingClass(ms: number) {
  return ms < 80 ? 'ping-good' : ms < 200 ? 'ping-ok' : 'ping-bad';
}

function filteredServers(): ListedServer[] {
  const q = $<HTMLInputElement>('#servers-search').value.trim().toLowerCase();
  const mode = $<HTMLSelectElement>('#servers-mode').value;
  const list = servers.filter((s) =>
    (!q || s.name.toLowerCase().includes(q) || s.ip.toLowerCase().includes(q)) && (!mode || s.modes.includes(mode)));
  const players = (s: ListedServer) => pings.get(s.ip)?.result?.playersOnline ?? s.playersOnline;
  const byKey = serverSort === 'players' ? (a: ListedServer, b: ListedServer) => players(b) - players(a)
    : serverSort === 'name' ? (a: ListedServer, b: ListedServer) => a.name.localeCompare(b.name, 'pl')
    : (a: ListedServer, b: ListedServer) => b.votes - a.votes;
  // promoted servers stay on top, like on the website
  return list.sort((a, b) => Number(b.promoted) - Number(a.promoted) || byKey(a, b));
}

/** The MOTD as the cards show it: live from the ping, else the list's. */
function motdOf(s: ListedServer): MotdSegment[][] {
  const live = pings.get(s.ip)?.result;
  return live ? live.motd : s.motdHtml.length ? s.motdHtml.map(motdFromHtml) : s.motdClean.map((t) => [{ text: t }]);
}

// votes in one click and a page for each server (serverPages.ts)
const serverPages = createServerPages($('#view-servers'), {
  api, toast, errorText, listApi: LIST_API,
  motd: (s) => renderMotd(motdOf(s)),
  live: (s) => pings.get(s.ip)?.result,
  pinged: (s, result, error) => {
    pings.set(s.ip, result ? { at: Date.now(), result: result as PingResult } : { at: Date.now(), error });
    document.querySelector<HTMLElement>(`.server[data-ip="${CSS.escape(s.ip)}"]`)?.replaceWith(serverCard(s));
  },
  openJoin: (s) => openJoin(s),
  signIn: () => showView('friends'),
});

function serverCard(s: ListedServer): HTMLElement {
  const ping = pings.get(s.ip);
  const live = ping?.result;
  const icon = el('img', { className: 'server-icon', alt: '', loading: 'lazy' });
  icon.src = live?.favicon ?? (s.hasIcon ? `${LIST_API}/servers/${s.id}/icon` : 'logo.png');

  // the name and the icon open the server's page
  const name = el('button', { type: 'button', className: 'server-name', title: t('Więcej o serwerze') }, el('b', { textContent: s.name }));
  const title = el('div', { className: 'server-title' }, name);
  if (s.promoted) title.append(el('span', { className: 'tag promo', textContent: 'Promowany' }));
  for (const m of s.modes.slice(0, 3)) title.append(el('span', { className: 'tag mode', textContent: m }));

  const motd = motdOf(s);

  const stats = el('div', { className: 'server-stats' });
  if (live) {
    stats.append(
      el('span', {}, el('b', { textContent: `${live.playersOnline}` }), ` / ${live.playersMax}`),
      el('span', { className: pingClass(live.latency), textContent: `${live.latency} ms` }),
    );
  } else if (ping?.error && s.online) {
    // the list sees it online but this computer gets no answer (a firewall, an antivirus, a network
    // that blocks game ports): the list's players, and why there is no ping on hover
    stats.append(el('span', {}, el('b', { textContent: `${s.playersOnline}` }), ` / ${s.playersMax}`),
      el('span', { className: 'muted no-ping', textContent: t('bez pingu'), title: t('Ten komputer nie dostał odpowiedzi od serwera ({0}). Lista serwerów widzi go jako działający – jeśli gra też się nie łączy, sprawdź zaporę, antywirusa albo sieć.', ping.error) }));
  } else if (ping?.error) {
    // why: shown on hover (no answer, refused, unknown address…)
    stats.append(el('span', { className: 'offline', textContent: 'Offline', title: ping.error }));
  } else {
    stats.append(el('span', {}, el('b', { textContent: `${s.playersOnline}` }), ` / ${s.playersMax}`), el('span', { className: 'sk ping-sk', title: 'Sprawdzanie…' }));
  }

  const play = el('button', { className: 'primary' }, el('i', { className: 'fa-solid fa-play' }), 'Graj');
  play.addEventListener('click', () => openJoin(s));
  const copy = el('button', { className: 'icon-btn', title: 'Kopiuj IP' }, el('i', { className: 'fa-regular fa-copy' }));
  copy.addEventListener('click', async () => {
    await navigator.clipboard.writeText(s.ip);
    toast(t('Skopiowano {0}', s.ip));
  });
  const actions = el('div', { className: 'server-actions' }, s.id ? serverPages.voteButton(s) : '', play, copy);
  for (const [url, icon, label] of [[s.website, 'fa-solid fa-globe', 'Strona'], [s.discord, 'fa-brands fa-discord', 'Discord']] as const) {
    if (!url?.startsWith('https://')) continue;
    // a plain button (not <a><button>) so it lines up with the others; the main process opens it in the browser
    const link = el('button', { className: 'icon-btn', title: label }, el('i', { className: icon }));
    link.addEventListener('click', () => window.open(url, '_blank'));
    actions.append(link);
  }

  const card = el('div', { className: `server${s.promoted ? ' promoted' : ''}` },
    icon,
    el('div', { className: 'server-main' }, title, el('span', { className: 'server-ip', textContent: s.ip }), renderMotd(motd)),
    el('div', { className: 'server-side' }, stats, actions));
  card.dataset.ip = s.ip;
  if (s.id) {
    // the whole card opens the server's page; its own buttons (vote, play, copy, links) do their own thing
    card.classList.add('clickable');
    card.tabIndex = 0;
    card.title = t('Więcej o serwerze');
    card.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button, a, input') && !(e.target as HTMLElement).closest('.server-name')) return;
      void serverPages.open(s);
    });
    // the page starts loading while the pointer is still on its way to click
    card.addEventListener('pointerenter', () => serverPages.prefetch(s));
    card.addEventListener('focus', () => serverPages.prefetch(s));
    card.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === card) {
        e.preventDefault();
        void serverPages.open(s);
      }
    });
  }
  return card;
}

// ---------- joining a server: pick a profile that fits ----------

let joinServer: ListedServer | undefined;
let joinProfile: string | undefined;

/** "latest-release" and friends as the real version id, so they can be compared with a server's versions. */
function resolvedVersion(id: string): string {
  if (id === 'latest-release') return versions.find((v) => v.type === 'release')?.id ?? id;
  if (id === 'latest-snapshot') return versions[0]?.id ?? id;
  return id;
}

/** The server's versions, newest first as in Mojang's list (unknown ones at the end). */
function serverVersions(s: ListedServer): string[] {
  const order = new Map(versions.map((v, i) => [v.id, i]));
  return [...s.versions].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9));
}

function fitsServer(p: Profile, s: ListedServer): boolean {
  return s.versions.includes(resolvedVersion(p.versionId));
}

function openJoin(s: ListedServer) {
  if (selectedRunning()) {
    // a game with our HUD switches servers by itself
    api.joinInGame(s.ip).then((ok: boolean) => toast(ok ? t('Gra łączy się z {0}.', s.ip) : t('Gra już działa.'), !ok));
    return;
  }
  if (launching) return toast(t('Gra już działa.'), true);
  joinServer = s;
  const remembered = store.settings.serverProfiles?.[s.ip];
  joinProfile = store.profiles.find((p) => p.id === remembered)?.id
    ?? store.profiles.find((p) => fitsServer(p, s))?.id
    ?? store.settings.selectedProfileId ?? store.profiles[0]?.id;
  const live = pings.get(s.ip)?.result;
  $<HTMLImageElement>('#join-icon').src = live?.favicon ?? (s.hasIcon ? `${LIST_API}/servers/${s.id}/icon` : 'logo.png');
  $('#join-name').textContent = s.name;
  const list = serverVersions(s);
  const range = list.length > 1 ? `${list[list.length - 1]} – ${list[0]}` : list[0];
  $('#join-meta').textContent = [s.ip, range && t('Wersje: {0}', range)].filter(Boolean).join(' · ');
  renderJoin();
  $('#join-modal').classList.remove('hidden');
}

function renderJoin() {
  const s = joinServer;
  if (!s) return;
  const known = s.versions.length > 0;
  $('#join-list').replaceChildren(...store.profiles.map((p) => {
    const fit = fitsServer(p, s);
    const b = el('button', { type: 'button', className: `join-choice${p.id === joinProfile ? ' selected' : ''}` },
      profileIconImg(p),
      el('div', { className: 'grow' }, p.name, el('small', { textContent: profileLabel(p) })),
      known ? el('span', { className: fit ? 'fit' : 'unfit', textContent: t(fit ? '✓ Pasuje' : 'Inna wersja') }) : '');
    b.addEventListener('click', () => {
      joinProfile = p.id;
      renderJoin();
    });
    b.addEventListener('dblclick', () => joinGo());
    return b;
  }));
  const anyFit = store.profiles.some((p) => fitsServer(p, s));
  const newest = serverVersions(s).find((v) => versions.some((x) => x.id === v));
  $('#join-hint').textContent = !known
    ? t('Serwer nie podaje wersji. Wybierz profil, którym chcesz się połączyć.')
    : anyFit
      ? t('Wybierz profil. Te z dopiskiem „Pasuje” mają wersję obsługiwaną przez serwer.')
      : t('Żaden profil nie ma wersji obsługiwanej przez serwer. Utwórz nowy albo spróbuj innej wersji.');
  $('#join-create').classList.toggle('hidden', !known || anyFit || !newest);
  if (newest) $('#join-create-label').textContent = t('Nowy profil {0}', newest);
}

async function joinGo() {
  const s = joinServer;
  const profileId = joinProfile;
  if (!s || !profileId) return;
  closeJoin();
  store.settings.selectedProfileId = profileId;
  store.settings.serverProfiles = { ...store.settings.serverProfiles, [s.ip]: profileId };
  await guard(() => api.saveSettings({ selectedProfileId: profileId, serverProfiles: store.settings.serverProfiles }));
  renderPlay();
  startGame(s.ip);
}

function closeJoin() {
  $('#join-modal').classList.add('hidden');
  joinServer = undefined;
}

$('#join-go').addEventListener('click', () => joinGo());
$('#join-close').addEventListener('click', closeJoin);
$('#join-modal').addEventListener('click', (e) => e.target === e.currentTarget && closeJoin());
$('#join-create').addEventListener('click', () => {
  const s = joinServer;
  const version = s && serverVersions(s).find((v) => versions.some((x) => x.id === v));
  if (!s || !version) return;
  busy($<HTMLButtonElement>('#join-create'), async () => {
    const profile = { ...(await api.newProfile()), name: s.name, versionId: version };
    const id: string | undefined = await guard(() => api.saveProfile(profile));
    if (!id) return;
    joinProfile = id;
    // the store update with the new profile arrives right after the save
    setTimeout(renderJoin, 100);
  });
});

/** Servers whose cards have been on screen: sorting, filtering or "more" does not make them appear again. */
const shownServers = new Set<string>();

function renderServers() {
  const list = filteredServers();
  const page = list.slice(0, shown);
  const cards = page.map(serverCard);
  appear(cards.filter((_, i) => !shownServers.has(page[i].ip)));
  for (const s of page) shownServers.add(s.ip);
  $('#server-list').replaceChildren(...cards);
  if (!servers.length && serversFailed) {
    const again = el('button', { type: 'button' }, el('i', { className: 'fa-solid fa-rotate' }), ' ', t('Spróbuj ponownie'));
    again.addEventListener('click', () => loadServers());
    $('#server-list').replaceChildren(el('p', { className: 'muted', textContent: serversFailed }), again);
  } else if (!servers.length) $('#server-list').replaceChildren(...skeletons('server', 5));
  else if (!list.length) $('#server-list').append(el('p', { className: 'muted appear', textContent: 'Brak serwerów pasujących do filtrów.' }));
  $('#servers-more').classList.toggle('hidden', list.length <= shown);
  pingVisible(page);
  // "Zagłosowano dziś" for the cards shown
  serverPages.checkVotes(page.map((s) => s.id));
  void renderPopularServers();
}

/** Pings the shown servers (6 at a time) and refreshes each card as answers arrive. */
let pingQueue: ListedServer[] = [];
let pinging = 0;
function pingVisible(page: ListedServer[]) {
  const fresh = (s: ListedServer) => {
    const p = pings.get(s.ip);
    return p && Date.now() - p.at < 60_000;
  };
  pingQueue = page.filter((s) => !fresh(s));
  const next = async () => {
    const s = pingQueue.shift();
    if (!s) return;
    pinging++;
    pings.set(s.ip, { at: Date.now() });
    try {
      const result = await api.pingServer(s.ip);
      pings.set(s.ip, 'offline' in result ? { at: Date.now(), error: result.offline } : { at: Date.now(), result });
    } catch (err) {
      pings.set(s.ip, { at: Date.now(), error: errorText(err) });
    }
    pinging--;
    const old = document.querySelector<HTMLElement>(`.server[data-ip="${CSS.escape(s.ip)}"]`);
    old?.replaceWith(serverCard(s));
    next();
  };
  for (let i = pinging; i < 6; i++) next();
}

/** Why the list could not be loaded, shown in its place until it is asked for again. */
let serversFailed = '';
async function loadServers(force = false) {
  serversFailed = '';
  const btn = $<HTMLButtonElement>('#servers-refresh');
  btn.disabled = true;
  btn.querySelector('i')?.classList.add('spin-icon');
  if (!servers.length || force) $('#server-list').replaceChildren(...skeletons('server', 5));
  // after the placeholders the list appears as new
  if (force) shownServers.clear();
  try {
    servers = await api.listServers(force);
    if (force) pings.clear();
    const modes = [...new Set(servers.flatMap((s) => s.modes))].sort((a, b) => a.localeCompare(b, 'pl'));
    const sel = $<HTMLSelectElement>('#servers-mode');
    const current = sel.value;
    fillSelect(sel, [{ value: '', label: t('Wszystkie tryby') }, ...modes.map((m) => ({ value: m, label: m }))], current);
    renderServers();
  } catch (err) {
    serversFailed = t('Nie udało się pobrać listy serwerów: {0}', errorText(err));
    if (servers.length) toast(serversFailed, true);
    // the list from before, or the reason with a button
    renderServers();
  } finally {
    btn.disabled = false;
    btn.querySelector('i')?.classList.remove('spin-icon');
  }
}

$('#servers-search').addEventListener('input', () => {
  shown = PAGE;
  renderServers();
});
$('#servers-mode').addEventListener('change', () => {
  shown = PAGE;
  renderServers();
});
document.querySelectorAll<HTMLButtonElement>('#servers-sort button').forEach((b) =>
  b.addEventListener('click', () => {
    serverSort = b.dataset.sort!;
    document.querySelectorAll('#servers-sort button').forEach((x) => x.classList.toggle('active', x === b));
    renderServers();
  }));
$('#servers-more').addEventListener('click', () => {
  shown += PAGE;
  renderServers();
});
$('#servers-refresh').addEventListener('click', () => loadServers(true));
// Load the list the first time the tab is opened (and again after it failed).
document.querySelector('.nav[data-view="servers"]')?.addEventListener('click', () => {
  if (!servers.length && !$<HTMLButtonElement>('#servers-refresh').disabled) loadServers();
});
// back to the list from a server's page; votes asked again (one may have signed in meanwhile)
document.querySelector('.nav[data-view="servers"]')?.addEventListener('click', () => {
  if (serverPages.isOpen()) serverPages.close();
  else if (servers.length) {
    serverPages.resetVotes();
    serverPages.checkVotes(filteredServers().slice(0, shown).map((s) => s.id));
  }
});

// ---------- mods, resource packs, shaders, modpacks (Modrinth, CurseForge) ----------

type Source = 'modrinth' | 'curseforge';
interface ProjectHit { id: string; slug: string; title: string; description: string; author: string; iconUrl?: string; downloads: number; categories: string[]; pageUrl?: string; manualOnly?: boolean }
interface InstalledItem { type: string; filename: string; enabled: boolean; title: string; projectId?: string; versionId?: string; versionNumber?: string; iconUrl?: string; source?: 'curseforge' }
interface ProjectVersion { id: string; projectId: string; name: string; versionNumber: string; type: 'release' | 'beta' | 'alpha'; date: string; gameVersions: string[]; loaders: string[]; downloads: number; manualUrl?: string }
interface UpdateInfo { type: string; filename: string; projectId: string; title: string; currentVersion: string; latestVersionId: string; latestVersion: string; source?: 'curseforge' }
interface ManualFile { title: string; fileName: string; url: string; folder: string; sha1?: string; size?: number }

/** Modrinth or CurseForge: the same page searches either. */
let contentSource: Source = 'modrinth';
/** The SlashClient server has no CurseForge key: CurseForge is shown as unavailable. */
let curseforgeUnavailable = false;

// ---------- version picker ----------

let resolvePicker: ((v: ProjectVersion | undefined) => void) | undefined;
let pickerArgs: { projectId: string; type: string; currentVersionId?: string; profileId: string; source?: Source } | undefined;

const TYPE_NAMES: Record<string, string> = { release: 'Wydanie', beta: 'Beta', alpha: 'Alfa' };

/** Short list of game versions, e.g. "26.3, 26.2 +4". */
function shortVersions(list: string[]): string {
  return list.length > 3 ? `${list.slice(-3).reverse().join(', ')} +${list.length - 3}` : [...list].reverse().join(', ');
}

let versionsRequest = 0;
async function renderVersionList() {
  if (!pickerArgs) return;
  const request = ++versionsRequest;
  const box = $('#versions-list');
  box.replaceChildren(...skeletons('project', 4));
  const onlyCompatible = $<HTMLInputElement>('#versions-compat').checked;
  const versions: ProjectVersion[] = (await guard(() => api.contentVersions(pickerArgs!.profileId, pickerArgs!.projectId, pickerArgs!.type, onlyCompatible, pickerArgs!.source))) ?? [];
  // a slow answer for a project picked before: its versions do not belong on this list
  if (request !== versionsRequest) return;
  box.replaceChildren(...appear(versions.slice(0, 60).map((v) => {
    const current = v.id === pickerArgs?.currentVersionId;
    let choose: HTMLElement;
    if (v.manualUrl && !current) {
      // the author keeps this file on CurseForge: the player downloads it from the file's page
      choose = el('a', { className: 'button-link', href: v.manualUrl, target: '_blank', title: t('Autor pozwala pobrać ten plik tylko ze strony CurseForge') },
        el('i', { className: 'fa-solid fa-arrow-up-right-from-square' }), t('Pobierz ręcznie'));
    } else {
      choose = el('button', { type: 'button', className: current ? '' : 'primary', disabled: current, textContent: current ? t('Zainstalowana') : t('Wybierz') });
      choose.addEventListener('click', () => closePicker(v));
    }
    return el('div', { className: `version-row${current ? ' current' : ''}` },
      el('div', {},
        el('b', {}, v.versionNumber, el('span', { className: `tag ${v.type}`, textContent: t(TYPE_NAMES[v.type] ?? v.type) })),
        el('div', { className: 'version-meta' },
          el('span', { textContent: v.name !== v.versionNumber ? v.name : '' }),
          el('span', { textContent: `MC ${shortVersions(v.gameVersions)}` }),
          el('span', { textContent: v.loaders.filter((l) => l !== 'minecraft').join(', ') }),
          el('span', { textContent: new Date(v.date).toLocaleDateString(locale(), { dateStyle: 'medium' }) }),
          el('span', {}, el('i', { className: 'fa-solid fa-download' }), ` ${fmtCount(v.downloads)}`))),
      choose);
  })));
  if (!versions.length) box.replaceChildren(el('p', { className: 'muted', textContent: onlyCompatible ? t('Brak wersji zgodnych z tym profilem. Odznacz filtr, żeby zobaczyć wszystkie.') : t('Brak wersji.') }));
}

/** Opens the version list for a project and resolves with the chosen version (or nothing). */
function chooseVersion(args: { title: string; projectId: string; type: string; currentVersionId?: string; profileId: string; source?: Source }): Promise<ProjectVersion | undefined> {
  closePicker(undefined);
  pickerArgs = args;
  $('#versions-title').textContent = t('Wersje: {0}', args.title);
  $('#versions-compat-wrap').classList.toggle('hidden', args.type === 'modpack');
  $<HTMLInputElement>('#versions-compat').checked = true;
  $('#versions-modal').classList.remove('hidden');
  renderVersionList();
  return new Promise((resolve) => (resolvePicker = resolve));
}

function closePicker(v: ProjectVersion | undefined) {
  $('#versions-modal').classList.add('hidden');
  resolvePicker?.(v);
  resolvePicker = undefined;
}

$('#versions-close').addEventListener('click', () => closePicker(undefined));
$('#versions-modal').addEventListener('click', (e) => e.target === e.currentTarget && closePicker(undefined));
$('#versions-compat').addEventListener('change', renderVersionList);
document.addEventListener('keydown', (e) => e.key === 'Escape' && resolvePicker && closePicker(undefined));

// ---------- updates of installed content ----------

let updates: UpdateInfo[] = [];
let updatesFor = '';
let updatesAt = 0;
let checkingUpdates = false;
/** The updates found, when they are of the profile on screen (the same mod may be older in another one). */
const updatesHere = () => (updatesFor === contentProfileId() ? updates : []);

/** Asks Modrinth (and CurseForge, for what came from there) about newer versions of everything in the profile (cached for 10 minutes). */
async function checkContentUpdates(force = false) {
  const profileId = contentProfileId();
  if (!profileId || checkingUpdates || (!force && updatesFor === profileId && Date.now() - updatesAt < 10 * 60_000)) return;
  checkingUpdates = true;
  renderContent();
  try {
    updates = await api.checkUpdates(profileId);
    updatesFor = profileId;
    updatesAt = Date.now();
    await refreshInstalled(); // recognised files now have names and icons
  } catch (err) {
    toast(errorText(err), true);
  } finally {
    checkingUpdates = false;
    renderContent();
  }
}

async function applyUpdates(items: { type: string; projectId: string; latestVersionId: string; title: string; source?: 'curseforge' }[], profileId = contentProfileId()) {
  if (!items.length) return;
  // another profile may be on screen (with its own list of updates) by the time these are in
  try {
    await api.updateContent(profileId, items);
  } catch (err) {
    // they stay on the list; which of a longer batch went in is asked the next time
    toast(errorText(err), true);
    if (updatesFor === profileId) updatesAt = 0;
    return refreshInstalled(true);
  }
  if (updatesFor === profileId) updates = updates.filter((u) => !items.some((i) => i.projectId === u.projectId && i.source === u.source));
  await refreshInstalled(true);
}

function renderUpdatesBar(forType: InstalledItem[]) {
  const bar = $('#updates-bar');
  bar.classList.toggle('hidden', !forType.length);
  const pending = updatesHere().filter((u) => u.type === contentType);
  const text = $('#updates-text');
  if (checkingUpdates) text.replaceChildren(el('span', { className: 'spinner' }), t('Sprawdzanie aktualizacji…'));
  else if (updatesFor !== contentProfileId()) text.replaceChildren(t('Nie sprawdzono jeszcze aktualizacji.'));
  else if (pending.length) text.replaceChildren(el('b', { textContent: t('Dostępne aktualizacje: {0}', pending.length) }));
  else text.replaceChildren(el('i', { className: 'fa-solid fa-circle-check' }), t('Wszystko jest aktualne.'));
  $<HTMLButtonElement>('#updates-check').disabled = checkingUpdates;
  $('#updates-all').classList.toggle('hidden', !pending.length || checkingUpdates);
}

$('#updates-check').addEventListener('click', () => checkContentUpdates(true));
$('#updates-all').addEventListener('click', () => applyUpdates(updatesHere().filter((u) => u.type === contentType)));

let contentType = 'mod';
let contentTab = 'browse';
let contentHits: ProjectHit[] = [];
let contentTotal = 0;
let contentLoading = false;
/** Index from which result cards animate in on the next render (new results only, no flicker on re-renders). */
let animateFrom: number | undefined;
let installed: InstalledItem[] = [];
const installing = new Set<string>();

/** The browser is on Odkrywaj (else in a profile's "Mody i zasoby"). */
let discovering = false;
/** What the shown results are for (searchKey): coming back to the browser keeps them instead of searching again. */
let searchedKey = '';
/** Search results already on screen: a later redraw (the installed list arriving) does not make them appear again. */
const shownHits = new Set<string>();
/** Profiles whose installed list has been on screen: it appears one by one only the first time. */
const installedShown = new Set<string>();
/** The profile the installed list is of. */
let installedFor = '';
const contentProfileId = () => $<HTMLSelectElement>(discovering ? '#discover-profile' : '#content-profile').value;
const fmtCount = (n: number) => (n >= 1e6 ? t('{0} mln', (n / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 })) : n >= 1e3 ? t('{0} tys.', Math.round(n / 1e3)) : String(n));

// ---------- mod checks: missing dependencies, wrong loader or game version, conflicts ----------

interface ModProblem { severity: 'error' | 'warning'; kind: string; file: string; mod: string; message: string; missingId?: string }
let modProblems: ModProblem[] = [];
let modProblemsFor: string | undefined;

/** The profile's dependency tree (modcheck.ts), read together with the check. */
let modGraph: ModNode[] | undefined;
let modGraphFor: string | undefined;
/** The tree for the profile on screen, with the names the list shows (Modrinth's title over the jar's own name). */
function graphNow(): ModNode[] | undefined {
  if (modGraphFor !== contentProfileId() || !modGraph) return undefined;
  const titles = new Map(installed.filter((i) => i.type === 'mod' && i.projectId).map((i) => [i.filename, i.title]));
  return modGraph.map((n) => (titles.has(n.file) ? { ...n, name: titles.get(n.file)! } : n));
}

async function runModCheck() {
  const profileId = contentProfileId();
  if (!profileId) return;
  const res: { nodes: ModNode[]; problems: ModProblem[] } | undefined = await guard(() => api.modGraph(profileId));
  if (profileId !== contentProfileId()) return;
  modProblems = res?.problems ?? [];
  modProblemsFor = profileId;
  if (res) {
    modGraph = res.nodes;
    modGraphFor = profileId;
  }
  renderModCheck();
  refreshOpenDetails();
}

/** The tree for the current profile, read now if the one on hand is for another profile or missing. */
async function freshGraph(): Promise<ModNode[]> {
  if (!graphNow()) await runModCheck();
  return graphNow() ?? [];
}

function renderModCheck() {
  const box = $('#mod-check');
  const show = contentType === 'mod' && contentTab === 'installed' && modProblemsFor === contentProfileId()
    && installed.some((i) => i.type === 'mod');
  box.classList.toggle('hidden', !show);
  if (!show) return;
  const errors = modProblems.filter((p) => p.severity === 'error').length;
  box.classList.toggle('ok', !modProblems.length);
  box.classList.toggle('bad', errors > 0);
  box.classList.toggle('warn', !errors && modProblems.length > 0);
  $('#mod-check-text').replaceChildren(...(!modProblems.length
    ? [el('i', { className: 'fa-solid fa-shield-halved' }), t('Nie wykryto problemów z modami.')]
    : [el('b', { textContent: errors ? t('Problemy z modami: {0}', modProblems.length) : t('Ostrzeżenia: {0}', modProblems.length) })]));
  $('#mod-problems').replaceChildren(...modProblems.map((p) => el('li', { className: p.severity },
    el('i', { className: p.severity === 'error' ? 'fa-solid fa-circle-xmark' : 'fa-solid fa-triangle-exclamation' }), p.message)));
  $('#mod-fix').classList.toggle('hidden', !modProblems.some((p) => p.kind === 'missing'));
}

/** Installs the missing mods (Modrinth, then CurseForge); true when none is left missing. */
async function installMissing(profileId: string, ids: string[]): Promise<boolean> {
  const res: { installed: string[]; notFound: string[] } | undefined = await guard(() => api.fixMissingMods(profileId, [...new Set(ids)]));
  if (!res) return false;
  if (res.installed.length) toast(t('Zainstalowano: {0}', res.installed.join(', ')));
  if (res.notFound.length) toast(t('Nie znaleziono na Modrinth ani CurseForge: {0}. Poszukaj ich ręcznie.', res.notFound.join(', ')), true);
  if (contentProfileId() === profileId) await refreshInstalled(true);
  return !res.notFound.length;
}

$('#mod-fix').addEventListener('click', () => {
  const profileId = contentProfileId();
  const ids = modProblems.filter((p) => p.kind === 'missing').map((p) => p.missingId!);
  busy($<HTMLButtonElement>('#mod-fix'), async () => {
    await installMissing(profileId, ids);
  });
});

/**
 * Before starting: real errors get a chance to stop the launch, warnings don't. Missing mods can
 * be installed right there, and the game then starts with them.
 */
async function confirmModsOk(profileId: string): Promise<boolean> {
  let problems: ModProblem[] = (await api.checkMods(profileId).catch(() => [])) ?? [];
  let errors = problems.filter((p) => p.severity === 'error');
  if (!errors.length) return true;
  const missing = errors.filter((p) => p.kind === 'missing' && p.missingId).map((p) => p.missingId!);
  const answer = await new Promise<'fix' | 'run' | 'cancel'>((resolve) => {
    let picked: 'fix' | 'run' | 'cancel' = 'cancel';
    const list = el('ul', { className: 'mod-launch-problems' }, ...errors.slice(0, 6).map((p) => el('li', { textContent: p.message })),
      ...(errors.length > 6 ? [el('li', { textContent: t('…i {0} więcej', errors.length - 6) })] : []));
    const run = el('button', { type: 'button' }, t('Uruchom mimo to'));
    const fix = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-wand-magic-sparkles' }), ` ${t('Zainstaluj brakujące i uruchom')}`);
    const close = modalWindow(t('Gra prawdopodobnie się nie uruchomi'), [list, el('p', { className: 'muted', textContent: missing.length ? t('Brakuje wymaganych modów. Launcher może je doinstalować z Modrinth albo CurseForge.') : t('Szczegóły i naprawa: Profile → Mody i zasoby → Zainstalowane.') })],
      missing.length ? [run, fix] : [run], () => resolve(picked), 'fr-group-modal mod-launch-check');
    run.addEventListener('click', () => { picked = 'run'; close(); });
    fix.addEventListener('click', () => { picked = 'fix'; close(); });
  });
  if (answer === 'cancel') return false;
  if (answer === 'run') return true;
  await installMissing(profileId, missing);
  // what is still wrong after installing asks once more
  problems = (await api.checkMods(profileId).catch(() => [])) ?? [];
  errors = problems.filter((p) => p.severity === 'error');
  if (!errors.length) return true;
  return confirmDialog({ title: t('Nadal są problemy z modami'), body: [el('ul', {}, ...errors.slice(0, 6).map((p) => el('li', { textContent: p.message })))], ok: t('Uruchom mimo to') });
}

// ---------- statistics ----------

interface StatsSummary {
  totalMs: number; sessions: number; avgMs: number; longestMs: number; streak: number; allTimeMs: number;
  byDay: { date: string; ms: number }[];
  byProfile: { profileId: string; name: string; ms: number; sessions: number }[];
  byServer: { address: string; ms: number; joins: number }[];
  byHour: number[];
  names: Record<string, string>;
}
let statsDays = 30;

/** Short durations for the charts: "3 h 20 min", "45 min". */
const fmtShort = (ms: number) => (ms < 60_000 ? '0 min' : fmtPlaytime(ms));

/** The statistics seen for each range (JSON): coming back to one draws it without the bars growing again. */
const statsSeen = new Map<number, string>();
/** The range and statistics on screen now. */
let statsShown = '';

async function renderStats() {
  const days = statsDays;
  const s: StatsSummary | undefined = await guard(() => api.getStats(days));
  if (!s || days !== statsDays) return;
  const pane = document.querySelector('.profile-pane[data-pane="stats"]');
  const json = JSON.stringify(s);
  pane?.classList.toggle('still', statsSeen.get(days) === json);
  statsSeen.set(days, json);
  if (statsShown === `${days}|${json}`) {
    void sessionSummary.renderHistory(pane);
    return;
  }
  statsShown = `${days}|${json}`;
  const card = (label: string, value: string, note = '', i = 0) => {
    const c = el('div', { className: 'stat-card glass-panel' }, el('small', { textContent: label }), el('b', { textContent: value }), el('span', { textContent: note }));
    c.style.animationDelay = `${i * 40}ms`;
    return c;
  };
  const rangeName = statsDays ? t('ostatnie {0} dni', statsDays) : t('od początku');
  $('#stat-cards').replaceChildren(
    card(t('Łącznie'), fmtShort(s.allTimeMs), t('we wszystkich profilach'), 0),
    card(t('W tym okresie'), fmtShort(s.totalMs), rangeName, 1),
    card(t('Sesje'), String(s.sessions), s.sessions ? t('średnio {0}, najdłuższa {1}', fmtShort(s.avgMs), fmtShort(s.longestMs)) : '', 2),
    card(t('Seria'), t(s.streak === 1 ? '{0} dzień' : '{0} dni', s.streak), t('dni z rzędu z graniem'), 3),
  );

  // days: one bar per day; for "all time" over many months, group into weeks so bars stay readable
  let buckets = s.byDay.map((d) => ({ label: d.date, ms: d.ms }));
  if (buckets.length > 120) {
    const weeks: { label: string; ms: number }[] = [];
    for (let i = 0; i < buckets.length; i += 7) weeks.push({ label: buckets[i].label, ms: buckets.slice(i, i + 7).reduce((a, b) => a + b.ms, 0) });
    buckets = weeks;
  }
  const max = Math.max(...buckets.map((b) => b.ms), 1);
  const fmtDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  $('#day-chart').replaceChildren(...buckets.map((b, i) => {
    const bar = el('div', { className: b.ms ? '' : 'zero', title: `${fmtDate(b.label)}: ${fmtShort(b.ms)}` });
    bar.style.height = `${Math.max(3, (b.ms / max) * 100)}%`;
    bar.style.animationDelay = `${Math.min(i * 12, 600)}ms`;
    return bar;
  }));
  $('#day-axis').replaceChildren(...(buckets.length ? [el('span', { textContent: fmtDate(buckets[0].label) }), el('span', { textContent: fmtDate(buckets[buckets.length - 1].label) })] : []));

  const rank = (rows: { name: string; ms: number; note: string }[], empty: string) => {
    const top = Math.max(...rows.map((r) => r.ms), 1);
    return rows.length ? rows.slice(0, 8).map((r, i) => {
      const fill = el('i');
      fill.style.width = `${(r.ms / top) * 100}%`;
      const row = el('div', { className: 'rank-row' },
        el('div', { className: 'rank-top' }, el('span', { textContent: r.name }), el('span', { textContent: r.note })),
        el('div', { className: 'rank-bar' }, fill));
      row.style.animationDelay = `${i * 40}ms`;
      return row;
    }) : [el('p', { className: 'muted', textContent: empty })];
  };
  $('#stats-profiles').replaceChildren(...rank(s.byProfile.map((p) => ({
    name: s.names[p.profileId] ?? p.name, ms: p.ms, note: `${fmtShort(p.ms)} · ${t('sesje: {0}', p.sessions)}`,
  })), t('Brak sesji w tym okresie.')));
  $('#stats-servers').replaceChildren(...rank(s.byServer.map((v) => ({
    name: v.address, ms: v.ms, note: `${fmtShort(v.ms)} · ${t('wejścia: {0}', v.joins)}`,
  })), t('Brak gry na serwerach w tym okresie.')));

  const hourMax = Math.max(...s.byHour, 1);
  $('#hour-chart').replaceChildren(...s.byHour.map((ms, h) => {
    const cell = el('div', { title: `${h}:00–${h + 1}:00 · ${fmtShort(ms)}` });
    cell.style.setProperty('--a', String(ms ? 0.15 + (ms / hourMax) * 0.85 : 0.03));
    return cell;
  }));
  void sessionSummary.renderHistory(document.querySelector('.profile-pane[data-pane="stats"]'));
}

document.querySelectorAll<HTMLButtonElement>('#stats-range button').forEach((b) =>
  b.addEventListener('click', () => {
    statsDays = Number(b.dataset.days);
    document.querySelectorAll('#stats-range button').forEach((x) => x.classList.toggle('active', x === b));
    renderStats();
  }));

// ---------- importing from other launchers ----------

interface FoundInstance { key: string; source: string; sourceName: string; name: string; versionId: string; loader: Profile['loader']; loaderVersion: string; mods: number; sharedDir: boolean; gameDir: string }
let foundInstances: FoundInstance[] = [];
const importChosen = new Set<string>();

// ---------- profiles whose folders are on disk but not on the list (after a lost list of profiles) ----------

async function refreshOrphans() {
  const n: number = (await api.orphanProfiles().catch(() => 0)) ?? 0;
  const btn = $('#profiles-recover');
  btn.classList.toggle('hidden', !n);
  btn.querySelector('span')!.textContent = t('Odzyskaj profile ({0})', n);
}
/** A folder that can come back as a profile, as the recovery window lists it. */
interface OrphanFolder { id: string; versionId: string; loader: string; loaderVersion: string; mods: number; worlds: string[]; worldCount: number; changedAt: number }
let orphanFolders: OrphanFolder[] = [];
const recoverChosen = new Set<string>();

/** The recovery window: every folder ticked at first, the player unticks the ones to leave on disk. */
$('#profiles-recover').addEventListener('click', async () => {
  $('#recover-list').replaceChildren(...skeletons('project', 2));
  $('#recover-modal').classList.remove('hidden');
  orphanFolders = (await guard(() => api.orphanList())) ?? [];
  recoverChosen.clear();
  for (const f of orphanFolders) recoverChosen.add(f.id);
  renderRecover();
});
$('#recover-close').addEventListener('click', () => $('#recover-modal').classList.add('hidden'));
$('#recover-all').addEventListener('click', () => {
  const all = recoverChosen.size < orphanFolders.length;
  recoverChosen.clear();
  if (all) for (const f of orphanFolders) recoverChosen.add(f.id);
  renderRecover();
});

function renderRecover() {
  const list = $('#recover-list');
  if (!orphanFolders.length) list.replaceChildren(el('p', { className: 'muted', textContent: t('Nie ma folderów do odzyskania.') }));
  else list.replaceChildren(...orphanFolders.map((f): HTMLElement => {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = recoverChosen.has(f.id);
    box.addEventListener('change', () => {
      if (box.checked) recoverChosen.add(f.id);
      else recoverChosen.delete(f.id);
      renderRecover();
    });
    const row = document.createElement('label');
    row.className = `join-choice perf-choice${recoverChosen.has(f.id) ? ' selected' : ''}`;
    const loader = LOADER_NAMES[f.loader as keyof typeof LOADER_NAMES];
    const details = [versionLabel(f.versionId), loader ? `${loader}${f.loaderVersion ? ` ${f.loaderVersion}` : ''}` : '', f.mods ? t('modów: {0}', f.mods) : '',
      f.worldCount ? t('światy: {0}', [...f.worlds, ...(f.worldCount > f.worlds.length ? ['…'] : [])].join(', ')) : ''].filter(Boolean).join(' · ');
    row.append(box, el('div', { className: 'grow' }, f.id, el('small', { textContent: details })),
      el('span', { className: 'import-src', textContent: f.changedAt ? fmtAgo(f.changedAt) : '' }));
    return row;
  }));
  const go = $<HTMLButtonElement>('#recover-go');
  go.disabled = !recoverChosen.size;
  go.querySelector('span')!.textContent = recoverChosen.size ? t('Przywróć zaznaczone ({0})', recoverChosen.size) : t('Przywróć zaznaczone');
  $('#recover-all').textContent = recoverChosen.size < orphanFolders.length ? t('Zaznacz wszystkie') : t('Odznacz wszystkie');
}

$('#recover-go').addEventListener('click', () => busy($<HTMLButtonElement>('#recover-go'), async () => {
  const n: number = await guard(() => api.recoverProfiles([...recoverChosen])) ?? 0;
  if (!n) return;
  $('#recover-modal').classList.add('hidden');
  store = await api.getStore();
  render();
  toast(t('Odzyskano profile: {0}. Sprawdź w ich ustawieniach wersję gry i loader.', n));
  await refreshOrphans();
}));

$('#import-open').addEventListener('click', async () => {
  $('#import-list').replaceChildren(...skeletons('project', 3));
  $('#import-modal').classList.remove('hidden');
  foundInstances = (await guard(() => api.findInstances())) ?? [];
  importChosen.clear();
  renderImport();
});

function renderImport() {
  const list = $('#import-list');
  if (!foundInstances.length) {
    list.replaceChildren(el('p', { className: 'muted', textContent: t('Nie znaleziono instancji w znanych miejscach. Wskaż folder ręcznie.') }));
  } else {
    list.replaceChildren(...foundInstances.map((i): HTMLElement => {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = importChosen.has(i.key);
      box.addEventListener('change', () => {
        if (box.checked) importChosen.add(i.key);
        else importChosen.delete(i.key);
        renderImport();
      });
      const row = document.createElement('label');
      row.className = `join-choice perf-choice${importChosen.has(i.key) ? ' selected' : ''}`;
      row.title = i.gameDir;
      const loader = LOADER_NAMES[i.loader];
      const details = [versionLabel(i.versionId), loader ? `${loader}${i.loaderVersion ? ` ${i.loaderVersion}` : ''}` : '', i.mods ? t('modów: {0}', i.mods) : '']
        .filter(Boolean).join(' · ');
      row.append(box, el('div', { className: 'grow' }, i.name, el('small', { textContent: details })), el('span', { className: 'import-src', textContent: i.sourceName }));
      return row;
    }));
  }
  $<HTMLButtonElement>('#import-go').disabled = !importChosen.size;
}

$('#import-folder').addEventListener('click', async () => {
  const more: FoundInstance[] | undefined = await guard(() => api.instancesFromFolder());
  if (!more) return;
  if (!more.length) return toast(t('W tym folderze nie ma instancji Prism, MultiMC, CurseForge, Modrinth App ani oficjalnego launchera.'), true);
  for (const i of more) {
    if (!foundInstances.some((x) => x.key === i.key)) foundInstances.push(i);
    importChosen.add(i.key);
  }
  renderImport();
});
$('#import-go').addEventListener('click', async () => {
  const keys = [...importChosen];
  $('#import-modal').classList.add('hidden');
  const created: string[] | undefined = await guard(() => api.importInstances(keys));
  // with changes not saved yet the form stays on their profile (the new one is on the list)
  if (created?.length && !profileUnsaved.isDirty()) {
    editingId = created[created.length - 1];
    renderProfiles();
  }
});
$('#import-close').addEventListener('click', () => $('#import-modal').classList.add('hidden'));
$('#import-modal').addEventListener('click', (e) => e.target === e.currentTarget && $('#import-modal').classList.add('hidden'));

// ---------- performance mods ----------

interface PerfPlanItem { slug: string; projectId?: string; title: string; why: string; iconUrl?: string; installed: boolean }
let perfPlan: PerfPlanItem[] = [];
const perfChosen = new Set<string>();

$('#perf-open').addEventListener('click', async () => {
  const profileId = contentProfileId();
  const profile = store.profiles.find((p) => p.id === profileId);
  if (!profile) return;
  if (profile.loader === 'vanilla') return toast(t('Mody wydajności wymagają mod loadera. Ustaw Fabric w ustawieniach profilu.'), true);
  $('#perf-sub').textContent = t('Sprawdzone mody przyspieszające grę, dobrane do profilu {0} ({1}).', profile.name, profileLabel(profile));
  $('#perf-list').replaceChildren(...skeletons('project', 4));
  $('#perf-modal').classList.remove('hidden');
  perfPlan = (await guard(() => api.perfPlan(profileId))) ?? [];
  perfChosen.clear();
  for (const p of perfPlan) if (p.projectId && !p.installed) perfChosen.add(p.projectId);
  renderPerf();
});

function renderPerf() {
  $('#perf-list').replaceChildren(...perfPlan.map((p): HTMLElement => {
    const available = !!p.projectId && !p.installed;
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = available && perfChosen.has(p.projectId!);
    box.disabled = !available;
    box.addEventListener('change', () => {
      if (box.checked) perfChosen.add(p.projectId!);
      else perfChosen.delete(p.projectId!);
      renderPerf();
    });
    const status: Node | string = p.installed ? el('span', { className: 'fit', textContent: t('✓ Zainstalowany') })
      : !p.projectId ? el('span', { className: 'unfit', textContent: t('Brak dla tej wersji') }) : '';
    const row = document.createElement('label');
    row.className = `join-choice perf-choice${available ? '' : ' off'}`;
    row.append(box, projectIcon(p.iconUrl),
      el('div', { className: 'grow' }, p.title, el('small', { textContent: p.why })), status);
    return row;
  }));
  const go = $<HTMLButtonElement>('#perf-go');
  go.disabled = !perfChosen.size;
  if (!perfPlan.some((p) => p.projectId && !p.installed)) $('#perf-sub').textContent = t('Wszystkie dostępne mody wydajności są już zainstalowane.');
}

$('#perf-go').addEventListener('click', async () => {
  const profileId = contentProfileId();
  const items = perfPlan.filter((p) => p.projectId && perfChosen.has(p.projectId)).map((p) => ({ projectId: p.projectId!, title: p.title }));
  $('#perf-modal').classList.add('hidden');
  await guard(() => api.installPerf(profileId, items));
  await refreshInstalled(true);
});
$('#perf-close').addEventListener('click', () => $('#perf-modal').classList.add('hidden'));
$('#perf-modal').addEventListener('click', (e) => e.target === e.currentTarget && $('#perf-modal').classList.add('hidden'));

function contentNotice() {
  const profile = store.profiles.find((p) => p.id === contentProfileId());
  const box = $('#content-notice');
  let text = '';
  if (contentType === 'mod' && profile?.loader === 'vanilla') text = 'Ten profil nie ma mod loadera. Ustaw Fabric, NeoForge lub Forge w ustawieniach profilu, żeby instalować mody.';
  else if (contentType === 'shader') text = profile?.loader === 'fabric' || profile?.loader === 'quilt'
    ? 'Shadery wymagają moda Iris. Znajdziesz go wyżej, w „Mody”.'
    : 'Shadery wymagają moda Iris (Fabric) albo Oculus (Forge/NeoForge).';
  else if (contentType === 'modpack') text = 'Modpack tworzy nowy profil z własnym folderem gry.';
  else if (contentType === 'datapack') text = 'Datapack instaluje się do wybranego świata. Zainstalowane datapacki znajdziesz w „Światy i zrzuty”, przy świecie.';
  box.textContent = text;
  box.classList.toggle('hidden', !text);
}

/** Pictures the page may show (see the Content-Security-Policy in index.html). */
const isProjectIcon = (url: string) => url.startsWith('https://cdn.modrinth.com/') || url.startsWith('https://media.forgecdn.net/');

function projectIcon(url?: string) {
  const img = el('img', { alt: '', loading: 'lazy' });
  img.src = url && isProjectIcon(url) ? url : 'logo.png';
  return img;
}

/** Where a hit goes, read before a window asks something: an import that ends meanwhile puts its own profile on screen. */
const contentPlace = () => ({ profileId: contentProfileId(), type: contentType, source: contentSource });

/** Whether an installed item is this search hit (the same project on the same site). */
const sameProject = (i: InstalledItem, hit: ProjectHit) => i.projectId === hit.id && (i.source ?? 'modrinth') === contentSource;

function hitCard(hit: ProjectHit): HTMLElement {
  const isInstalled = installed.some((i) => sameProject(i, hit));
  const btn = el('button', { className: isInstalled ? '' : 'primary', disabled: installing.has(hit.id) },
    installing.has(hit.id) ? el('span', { className: 'spinner' }) : el('i', { className: isInstalled ? 'fa-solid fa-check' : 'fa-solid fa-download' }),
    installing.has(hit.id) ? 'Instaluję…' : isInstalled ? 'Zainstalowany' : contentType === 'modpack' ? 'Utwórz profil' : 'Instaluj');
  btn.addEventListener('click', () => installHit(hit));
  const pick = el('button', { type: 'button', className: 'icon-btn', title: t('Wybierz wersję') }, el('i', { className: 'fa-solid fa-code-branch' }));
  const choose = async (at = contentPlace()) => {
    const v = await chooseVersion({ title: hit.title, projectId: hit.id, ...at });
    if (v) installHit(hit, v.id, at);
  };
  pick.addEventListener('click', () => choose());
  const extra: HTMLElement[] = [];
  const preview: HTMLElement[] = [];
  // a resource pack's textures next to the game's, before installing it (packPreview.ts)
  if (contentType === 'resourcepack' && !hit.manualOnly) {
    const eye = el('button', { type: 'button', className: 'icon-btn', title: t('Podgląd tekstur') }, el('i', { className: 'fa-solid fa-eye' }));
    eye.addEventListener('click', () => {
      const at = contentPlace();
      openPackPreview({ api, profileId: () => at.profileId, source: () => at.source, install: () => installHit(hit, undefined, at) }, hit);
    });
    preview.push(eye);
  }
  // the details window with the project's pictures (projectDetails.ts): the icon, the title or the button
  const details = () => {
    const at = contentPlace();
    openProjectDetails({
      api, source: at.source, type: at.type, installed: isInstalled,
      installLabel: isInstalled ? t('Zainstalowany') : at.type === 'modpack' ? t('Utwórz profil') : t('Instaluj'),
      install: () => installHit(hit, undefined, at), chooseVersion: () => choose(at), fmtCount,
    }, hit);
  };
  const info = el('button', { type: 'button', className: 'icon-btn', title: t('Szczegóły') }, el('i', { className: 'fa-solid fa-circle-info' }));
  info.addEventListener('click', details);
  const logo = projectIcon(hit.iconUrl);
  const name = el('b', { className: 'pd-open' }, hit.title, el('small', { textContent: t('od {0}', hit.author) }));
  logo.classList.add('pd-open');
  logo.addEventListener('click', details);
  name.addEventListener('click', details);
  if (hit.manualOnly) extra.push(el('span', { className: 'tag beta', textContent: t('Pobieranie tylko ze strony CurseForge'), title: t('Autor nie pozwala pobierać plików poza CurseForge: launcher pokaże link do strony pliku') }));
  return el('div', { className: 'project' },
    logo,
    el('div', { className: 'project-main' },
      name,
      el('p', { textContent: hit.description, title: hit.description }),
      el('div', { className: 'project-meta' },
        el('span', {}, el('i', { className: 'fa-solid fa-download' }), ` ${fmtCount(hit.downloads)}`),
        el('span', { textContent: hit.categories.slice(0, 4).join(' · ') }), ...extra)),
    el('div', { className: 'project-actions' }, btn, info, ...preview, pick));
}

const itemKey = (i: { type: string; filename: string }) => `${i.type}:${i.filename}`;
/** Rows ticked in the Installed list (all kinds, this profile); actions take only those the search shows. */
let selectedItems = new Set<string>();
/** The last row clicked, for Shift+click ranges. */
let selectAnchor: string | undefined;
/** The visible rows of the Installed list, in order (keys). */
let shownOrder: string[] = [];
/** Mods whose details (dependencies) are open. */
const openDetails = new Set<string>();

function selectionShown(): InstalledItem[] {
  const keys = new Set(visibleSelection(shownOrder, selectedItems));
  return installed.filter((i) => keys.has(itemKey(i)));
}

/** Ticks and the bar change in place: no redraw of the list. */
function syncSelection() {
  document.querySelectorAll<HTMLElement>('#content-list .project[data-key]').forEach((card) => {
    const on = selectedItems.has(card.dataset.key!);
    card.classList.toggle('selected', on);
    const box = card.querySelector<HTMLInputElement>('.row-pick');
    if (box) box.checked = on;
  });
  renderSelectBar();
}

function renderSelectBar() {
  const bar = $('#select-bar');
  const picked = contentTab === 'installed' ? selectionShown() : [];
  bar.classList.toggle('hidden', !picked.length);
  if (!picked.length) return;
  $('#select-text').replaceChildren(el('b', { textContent: t('Zaznaczone: {0}', picked.length) }));
  $('#select-all').textContent = t('Zaznacz wszystkie ({0})', shownOrder.length);
  $('#select-all').classList.toggle('hidden', picked.length === shownOrder.length);
  const pendingUpdates = picked.filter((i) => updatesHere().some((u) => u.type === i.type && u.filename === i.filename));
  $('#select-update').classList.toggle('hidden', !pendingUpdates.length);
  $('#select-update-n').textContent = pendingUpdates.length ? ` (${pendingUpdates.length})` : '';
  $('#select-enable').classList.toggle('hidden', !picked.some((i) => !i.enabled));
  $('#select-disable').classList.toggle('hidden', !picked.some((i) => i.enabled));
}

/** Details of a mod under its row, kept open across redraws and refreshed when the tree arrives. */
function refreshOpenDetails() {
  document.querySelectorAll<HTMLElement>('#content-list .project[data-key]').forEach((card) => {
    const old = card.querySelector('.mod-deps');
    card.querySelector('.fa-sitemap')?.parentElement?.classList.toggle('active', openDetails.has(card.dataset.key!));
    if (!openDetails.has(card.dataset.key!)) {
      old?.remove();
      return;
    }
    const filename = card.dataset.key!.slice(4);
    const details = depsDetails(graphNow()?.find((n) => n.file === filename), graphNow(), goToMod);
    if (old) old.replaceWith(details);
    else card.append(details);
  });
}

/** A click on a mod in "Wymaga" / "Potrzebny dla": that mod's row, with its details open. */
function goToMod(filename: string) {
  const key = `mod:${filename}`;
  if (!shownOrder.includes(key)) {
    $<HTMLInputElement>('#installed-search').value = '';
    renderContent();
  }
  openDetails.add(key);
  refreshOpenDetails();
  const card = document.querySelector<HTMLElement>(`#content-list .project[data-key="${CSS.escape(key)}"]`);
  if (!card) return;
  card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  card.classList.remove('flash');
  void card.offsetWidth;
  card.classList.add('flash');
}

const packsShared = (profileId: string) => !!store.profiles.find((p) => p.id === profileId)?.sharedPacks;

/**
 * Removed files wait in the profile while the notification offers "Cofnij", then go to the system trash.
 * Answers the ones that stayed (a running game holds them), or undefined when nothing was removed.
 */
async function removeWithUndo(profileId: string, items: InstalledItem[], message: string): Promise<InstalledItem[] | undefined> {
  const res: { id: string; removed: number; failed: { type: string; filename: string }[] } | undefined = await guard(() => api.binContent(profileId, items.map((i) => ({ type: i.type, filename: i.filename }))));
  if (!res) return undefined;
  const stayed = items.filter((i) => res.failed.some((f) => f.type === i.type && f.filename === i.filename));
  for (const i of items) if (!stayed.includes(i)) selectedItems.delete(itemKey(i));
  toast(stayed.length ? t('Usunięto: {0}. Nie udało się usunąć (plik jest w użyciu, zamknij grę): {1}', res.removed, stayed.map((i) => i.title).join(', ')) : message, stayed.length > 0, {
    label: t('Cofnij'), icon: 'fa-trash',
    run: () => guard(async () => {
      const back: { restored: number; skipped: string[] } = await api.unbinContent(profileId, res.id);
      if (back.skipped.length) toast(t('Nie przywrócono (jest już plik o tej nazwie): {0}', back.skipped.join(', ')), true);
      else toast(t('Przywrócono: {0}', back.restored));
      if (contentProfileId() === profileId) await refreshInstalled();
    }),
    onGone: () => void api.binDone(profileId, res.id).catch(() => {}),
  });
  if (contentProfileId() === profileId) await refreshInstalled();
  return stayed;
}

/** After a disable or removal: libraries nothing needs any more, offered for removal (trash, with "Cofnij"). */
async function offerOrphans(profileId: string, nodes: ModNode[], away: string[]) {
  const orphans = orphansAfter(nodes, away);
  if (!orphans.length) return;
  const chosen = await pickOrphans(orphans);
  if (!chosen.length) return;
  const items = chosen.map((n) => installed.find((i) => i.type === 'mod' && i.filename === n.file)).filter((i): i is InstalledItem => !!i);
  await removeWithUndo(profileId, items, t('Usunięto niepotrzebne biblioteki: {0}', chosen.map((n) => n.name).join(', ')));
}

const titleOf = (i: InstalledItem, nodes: ModNode[]) => (i.type === 'mod' ? nodes.find((n) => n.file === i.filename)?.name : undefined) ?? i.title;

/**
 * Disabling one or many: mods others need get the warning first (cancel / anyway / with the mods
 * that need them), and afterwards the libraries left without a user are offered for removal.
 */
async function disableItems(items: InstalledItem[]): Promise<boolean> {
  const profileId = contentProfileId();
  const targets = items.filter((i) => i.enabled);
  if (!targets.length) return true;
  const nodes = targets.some((i) => i.type === 'mod') ? await freshGraph() : [];
  const mods = targets.filter((i) => i.type === 'mod').map((i) => i.filename);
  const broken = brokenBy(nodes, mods);
  let choice: 'anyway' | 'together' = 'anyway';
  if (broken.length) {
    const answer = await askDependants('disable', targets.map((i) => titleOf(i, nodes)), broken);
    if (answer === 'cancel') return false;
    choice = answer;
  }
  const plan = planChange(nodes, 'disable', mods, choice);
  const off = [...targets.filter((i) => i.type !== 'mod'), ...plan.disable.map((f) => ({ type: 'mod', filename: f }))];
  const ok = await guard(() => api.toggleContentMany(profileId, off.map((i) => ({ type: i.type, filename: i.filename })), false));
  await refreshInstalled();
  if (ok === undefined) return false;
  if (mods.length) await offerOrphans(profileId, nodes, plan.away);
  return true;
}

async function enableItems(items: InstalledItem[]) {
  const profileId = contentProfileId();
  await guard(() => api.toggleContentMany(profileId, items.filter((i) => !i.enabled).map((i) => ({ type: i.type, filename: i.filename })), true));
  await refreshInstalled();
}

/** Removing one or many: the same warning as disabling (the mods that need them are only disabled), a confirmation, "Cofnij". */
async function removeItems(items: InstalledItem[]): Promise<boolean> {
  if (!items.length) return true;
  const profileId = contentProfileId();
  const nodes = items.some((i) => i.type === 'mod') ? await freshGraph() : [];
  const mods = items.filter((i) => i.type === 'mod').map((i) => i.filename);
  const broken = brokenBy(nodes, mods);
  let choice: 'anyway' | 'together' = 'anyway';
  const names = items.map((i) => titleOf(i, nodes));
  if (broken.length) {
    const answer = await askDependants('remove', names, broken);
    if (answer === 'cancel') return false;
    choice = answer;
  } else {
    const question = items.length === 1 ? t('Usunąć {0}?', names[0]) : t('Usunąć zaznaczone ({0})?', items.length);
    const detail = [
      ...(items.some((i) => i.type === 'resourcepack') && packsShared(profileId) ? [t('To wspólna paczka: zniknie ze wszystkich profili ze wspólnym folderem paczek zasobów.')] : []),
      t('Pliki trafią do kosza systemowego. Zaraz po usunięciu możesz to cofnąć.'),
    ].join(' ');
    if (!(await ask(question, t('Usuń'), { danger: true, okIcon: 'fa-trash', detail }))) return false;
  }
  const plan = planChange(nodes, 'remove', mods, choice);
  if (plan.disable.length) await guard(() => api.toggleContentMany(profileId, plan.disable.map((f) => ({ type: 'mod', filename: f })), false));
  const message = items.length === 1 ? t('Usunięto {0}.', names[0]) : t('Usunięto zaznaczone ({0}).', items.length);
  const stayed = await removeWithUndo(profileId, items, message);
  if (!stayed) return false;
  // a mod that stayed still needs its libraries
  if (mods.length) await offerOrphans(profileId, nodes, plan.away.filter((f) => !stayed.some((i) => i.type === 'mod' && i.filename === f)));
  return true;
}

function installedCard(item: InstalledItem): HTMLElement {
  const key = itemKey(item);
  // built by hand: el('input', …) makes the TypeScript checker give up on the props union
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = item.enabled;
  const switchLabel = document.createElement('label');
  switchLabel.className = 'switch';
  switchLabel.title = item.enabled ? 'Wyłącz' : 'Włącz';
  switchLabel.append(toggle, document.createElement('span'));
  toggle.addEventListener('change', () => guard(async () => {
    if (toggle.checked) await enableItems([item]);
    // the warning was cancelled: the switch goes back
    else if (!(await disableItems([item]))) toggle.checked = true;
  }));
  const remove = el('button', { className: 'icon-btn danger', title: 'Usuń' }, el('i', { className: 'fa-solid fa-trash' }));
  remove.addEventListener('click', () => removeItems([item]));
  const pick = document.createElement('input');
  pick.type = 'checkbox';
  pick.className = 'row-pick';
  pick.title = t('Zaznacz (Shift: zakres, Ctrl+A: wszystkie)');
  pick.checked = selectedItems.has(key);
  pick.addEventListener('click', (e) => {
    selectedItems = e.shiftKey ? selectRange(shownOrder, selectedItems, selectAnchor, key, pick.checked) : selectRange(shownOrder, selectedItems, key, key, pick.checked);
    selectAnchor = key;
    syncSelection();
  });
  const update = updatesHere().find((u) => u.type === item.type && u.filename === item.filename);
  const actions: HTMLElement[] = [];
  if (update) {
    const btn = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-circle-arrow-up' }), t('Aktualizuj'));
    btn.addEventListener('click', () => busy(btn, () => applyUpdates([update])));
    actions.push(btn);
  }
  if (item.type === 'mod') {
    const deps = el('button', { type: 'button', className: `icon-btn${openDetails.has(key) ? ' active' : ''}`, title: t('Zależności') }, el('i', { className: 'fa-solid fa-sitemap' }));
    deps.addEventListener('click', () => {
      if (openDetails.has(key)) openDetails.delete(key);
      else openDetails.add(key);
      deps.classList.toggle('active', openDetails.has(key));
      refreshOpenDetails();
      if (openDetails.has(key) && !graphNow()) runModCheck();
    });
    actions.push(deps);
  }
  if (item.projectId) {
    const versions = el('button', { type: 'button', className: 'icon-btn', title: t('Zmień wersję') }, el('i', { className: 'fa-solid fa-code-branch' }));
    versions.addEventListener('click', async () => {
      const profileId = contentProfileId();
      const v = await chooseVersion({ title: item.title, projectId: item.projectId!, type: item.type, currentVersionId: item.versionId, profileId, source: item.source ?? 'modrinth' });
      if (v) applyUpdates([{ type: item.type, projectId: item.projectId!, latestVersionId: v.id, title: item.title, source: item.source }], profileId);
    });
    actions.push(versions);
  }
  const card = el('div', { className: `project installed-row${item.enabled ? '' : ' disabled'}${selectedItems.has(key) ? ' selected' : ''}` },
    pick,
    projectIcon(item.iconUrl),
    el('div', { className: 'project-main' },
      el('b', {}, item.title, el('small', { textContent: item.versionNumber ?? '' }),
        ...(update ? [el('span', { className: 'tag update', textContent: t('Nowa wersja: {0}', update.latestVersion) })] : [])),
      el('p', { textContent: item.filename })),
    el('div', { className: 'project-actions' }, ...actions, switchLabel, remove));
  card.dataset.key = key;
  if (openDetails.has(key)) card.append(depsDetails(graphNow()?.find((n) => n.file === item.filename), graphNow(), goToMod));
  return card;
}

function renderContent() {
  contentNotice();
  void renderPopularContent();
  const isPack = contentType === 'modpack';
  // datapacks live in worlds (listed in Worlds), so like modpacks they only have the browser; they come from Modrinth only
  const browseOnly = isPack || contentType === 'datapack';
  $('#content-source').classList.toggle('hidden', contentType === 'datapack');
  // a modpack makes a profile of its own: on Odkrywaj there is no profile to pick for it
  $('#discover-target').classList.toggle('hidden', isPack);
  $('#modpack-import').classList.toggle('hidden', !isPack);
  $('#perf-open').classList.toggle('hidden', contentType !== 'mod');
  renderModCheck();
  $('#content-tab').classList.toggle('hidden', browseOnly);
  $('#content-search-bar').classList.toggle('hidden', contentTab === 'installed' && !browseOnly);
  const forType = installed.filter((i) => i.type === contentType);
  $('#installed-count').textContent = forType.length ? `(${forType.length})` : '';
  const list = $('#content-list');
  const from = animateFrom;
  animateFrom = undefined;
  renderUpdatesBar(contentTab === 'installed' && !browseOnly ? forType : []);
  if (contentTab === 'installed' && !browseOnly) {
    const query = $<HTMLInputElement>('#installed-search').value;
    const shown = forType.filter((i) => matchesInstalled(i, query));
    shownOrder = shown.map(itemKey);
    const cards = shown.map(installedCard);
    const animate = from !== undefined && !installedShown.has(installedFor);
    installedShown.add(installedFor);
    list.replaceChildren(...(animate ? appear(cards) : cards));
    const muted = animate ? 'muted appear' : 'muted';
    if (!forType.length) list.append(el('p', { className: muted, textContent: 'Nic tu jeszcze nie ma.' }));
    else if (!shown.length) list.append(el('p', { className: muted, textContent: t('Nic nie pasuje do „{0}”.', query.trim()) }));
    if (contentType === 'resourcepack' && packsShared(contentProfileId())) {
      list.prepend(el('p', { className: muted, textContent: t('Wspólny folder: instalowanie, wyłączanie i usuwanie paczek działa we wszystkich profilach z tą opcją.') }));
    }
    $('#content-more').classList.add('hidden');
    renderSelectBar();
    return;
  }
  shownOrder = [];
  renderSelectBar();
  if (contentSource === 'curseforge' && contentType !== 'datapack' && curseforgeUnavailable && !contentLoading) {
    list.replaceChildren(el('div', { className: 'notice content-unavailable appear' },
      el('i', { className: 'fa-solid fa-plug-circle-xmark' }), ' ',
      t('CurseForge jest teraz niedostępny w SlashClient (serwer nie ma klucza API CurseForge). Modrinth działa normalnie.')));
    $('#content-more').classList.add('hidden');
    return;
  }
  const cards = contentHits.map(hitCard);
  const fresh = cards.filter((_, i) => !shownHits.has(contentHits[i].id));
  if (from !== undefined) appear(fresh);
  contentHits.forEach((h) => shownHits.add(h.id));
  list.replaceChildren(...cards);
  if (contentLoading) list.append(...skeletons('project', contentHits.length ? 3 : 6));
  else if (!contentHits.length) list.append(el('p', { className: from !== undefined ? 'muted appear' : 'muted', textContent: 'Brak wyników.' }));
  $('#content-more').classList.toggle('hidden', contentLoading || contentHits.length >= contentTotal);
}

/** Folds case and Polish letters, so "zrodla" finds "Źródła". */
function folded(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
}

/** The installed-tab search: every word must be in the name, the file name or the version. */
function matchesInstalled(item: { title: string; filename: string; versionNumber?: string }, query: string): boolean {
  const hay = folded(`${item.title} ${item.filename} ${item.versionNumber ?? ''}`);
  return folded(query).split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

async function refreshInstalled(animate = false) {
  const profileId = contentProfileId();
  if (!profileId) return;
  const list: InstalledItem[] = (await guard(() => api.listContent(profileId))) ?? [];
  if (profileId !== contentProfileId()) return;
  // the same list as on screen (coming back to the pane): nothing to redraw
  const same = installedFor === profileId && JSON.stringify(list) === JSON.stringify(installed);
  if (installedFor !== profileId) {
    selectedItems = new Set();
    openDetails.clear();
    selectAnchor = undefined;
  } else {
    // removed files leave the selection
    const present = new Set(list.map(itemKey));
    selectedItems = new Set([...selectedItems].filter((k) => present.has(k)));
  }
  installed = list;
  installedFor = profileId;
  if (animate && contentTab === 'installed') animateFrom = 0;
  if (!same) renderContent();
  else animateFrom = undefined;
  refreshManual();
  if (contentType === 'mod' && contentTab === 'installed') runModCheck();
}

/**
 * Results seen in this run, by profile, kind, site and search text: switching Modrinth/CurseForge
 * or mods/packs back and forth shows them at once instead of searching again (fresh for a while).
 */
const searchCache = new Map<string, { hits: ProjectHit[]; total: number; at: number }>();
const SEARCH_FRESH_MS = 5 * 60_000;
const searchKey = () => {
  // the profile's game version and loader too: results are for them
  const p = store.profiles.find((x) => x.id === contentProfileId());
  return [contentProfileId(), p?.versionId, p?.loader, contentType, contentType === 'datapack' ? 'modrinth' : contentSource, $<HTMLInputElement>('#content-search').value.trim()].join('|');
};

/** Shows the kept results for what is chosen now, or searches when there are none (or they are old). */
function showOrSearch() {
  const kept = searchCache.get(searchKey());
  if (!kept || Date.now() - kept.at > SEARCH_FRESH_MS) {
    contentHits = [];
    renderContent();
    void searchContent();
    return;
  }
  // a search still on its way for the previous choice must not land here
  searchRequest++;
  contentLoading = false;
  searchedKey = searchKey();
  contentHits = kept.hits;
  contentTotal = kept.total;
  // seen before: they are simply there, without appearing one by one as fresh results do
  shownHits.clear();
  for (const h of kept.hits) shownHits.add(h.id);
  animateFrom = undefined;
  renderContent();
}

let searchRequest = 0;
async function searchContent(append = false) {
  const request = ++searchRequest;
  searchedKey = searchKey();
  contentLoading = true;
  if (!append) {
    contentHits = [];
    shownHits.clear();
  }
  renderContent();
  const source = contentType === 'datapack' ? 'modrinth' : contentSource;
  const res: { hits: ProjectHit[]; total: number; unavailable?: boolean } | undefined =
    await guard(() => api.searchContent(contentProfileId(), $<HTMLInputElement>('#content-search').value.trim(), contentType, append ? contentHits.length : 0, source));
  if (request !== searchRequest) return;
  contentLoading = false;
  if (source === 'curseforge') curseforgeUnavailable = !!res?.unavailable;
  if (!res) return renderContent();
  animateFrom = append ? contentHits.length : 0;
  contentHits = append ? [...contentHits, ...res.hits] : res.hits;
  contentTotal = res.total;
  searchCache.set(searchKey(), { hits: contentHits, total: contentTotal, at: Date.now() });
  renderContent();
}

async function installHit(hit: ProjectHit, versionId?: string, { profileId, type, source } = contentPlace()) {
  // a datapack goes into one world: ask which before anything starts
  const world = type === 'datapack' ? await profileFiles.pickWorld(profileId, hit.title) : undefined;
  if (type === 'datapack' && !world) return;
  installing.add(hit.id);
  renderContent();
  try {
    // progress and the result are shown in the task panel (see the task section)
    if (type === 'modpack') offerManual(await api.installModpack(hit.id, hit.title, hit.iconUrl, versionId, source));
    else if (world) await api.installDatapack(profileId, world, hit.id, hit.title, hit.iconUrl, versionId);
    else {
      const res: { manual: ManualFile[] } = await api.installContent(profileId, hit.id, type, hit.title, hit.iconUrl, versionId, source);
      await refreshInstalled();
      if (res.manual.length) await openManual(profileId);
    }
  } catch {
    // already reported in the task panel
  } finally {
    installing.delete(hit.id);
    renderContent();
  }
}

// ---------- "Popularne wśród znajomych" on Mody / Odkrywaj and Serwery (friendsPopular.ts) ----------

const popular = createPopularSource({ api });
/** Sections the player opened in full ("Pokaż wszystkie"). */
const popularOpen = new Set<string>();
/** Folded to the heading, remembered for Mody and for Serwery apart. */
const popularFolded = new Set<string>();
for (const place of ['content', 'servers']) {
  try {
    if (localStorage.getItem(`slash.popularFolded.${place}`) === '1') popularFolded.add(place);
  } catch {
    // no storage: open
  }
}
function foldPopular(place: string) {
  if (!popularFolded.delete(place)) popularFolded.add(place);
  try {
    localStorage.setItem(`slash.popularFolded.${place}`, popularFolded.has(place) ? '1' : '0');
  } catch {
    // not remembered
  }
  // drawn anew: a server pinged while folded shows its answer
  const box = place === 'servers' ? $('#friends-popular-servers') : $('#friends-popular-content');
  void (place === 'servers' ? renderPopularServers() : renderPopularContent()).then(() => box.querySelector<HTMLElement>('.friends-popular-fold')?.focus());
}
/** Cards shown before "Pokaż wszystkie". */
const POPULAR_FEW = 3;

/** The section above the results: a heading and the first few cards; empty hides it. */
function popularSection(box: HTMLElement, key: string, cards: HTMLElement[], listClass: string) {
  if (!cards.length) {
    box.classList.add('hidden');
    box.replaceChildren();
    return;
  }
  const open = popularOpen.has(key);
  const place = key.startsWith('content') ? 'content' : 'servers';
  const folded = popularFolded.has(place);
  const fold = el('button', { type: 'button', className: 'friends-popular-fold', title: folded ? t('Rozwiń') : t('Zwiń') },
    el('i', { className: 'fa-solid fa-user-group' }), ` ${t('Popularne wśród znajomych')}${folded ? ` (${cards.length})` : ''} `,
    el('i', { className: `fa-solid ${folded ? 'fa-chevron-down' : 'fa-chevron-up'}` }));
  fold.setAttribute('aria-expanded', String(!folded));
  fold.addEventListener('click', () => foldPopular(place));
  const head = el('div', { className: 'friends-popular-head' }, el('h3', {}, fold));
  if (!folded && cards.length > POPULAR_FEW) {
    const more = el('button', { type: 'button', className: 'friends-popular-more' }, open ? t('Pokaż mniej') : t('Pokaż wszystkie ({0})', cards.length));
    more.addEventListener('click', () => {
      if (open) popularOpen.delete(key);
      else popularOpen.add(key);
      popularSection(box, key, cards, listClass);
    });
    head.append(more);
  }
  box.replaceChildren(head, ...(folded ? [] : [el('div', { className: listClass }, ...(open ? cards : cards.slice(0, POPULAR_FEW)))]));
  box.classList.remove('hidden');
}

let popularContentRequest = 0;
/** Mods, packs or shaders of the kind and site shown, while browsing without a search. */
async function renderPopularContent() {
  const request = ++popularContentRequest;
  const box = $('#friends-popular-content');
  const type = contentType;
  const source = contentSource;
  const browsing = contentTab === 'browse' && ['mod', 'resourcepack', 'shader'].includes(type) && !$<HTMLInputElement>('#content-search').value.trim();
  if (!browsing) return popularSection(box, '', [], '');
  const profile = store.profiles.find((p) => p.id === contentProfileId());
  // mods for another loader would not fit this profile: the server leaves them out
  const data = await popular.get(profile?.loader ?? '');
  const items: PopularContent[] = data?.content.filter((c) => c.type === type && c.source === source) ?? [];
  const hits: ProjectHit[] = items.length ? await popular.hits(source, items.map((i) => i.id)) : [];
  if (request !== popularContentRequest) return;
  const cards = items.flatMap((item) => {
    const hit = hits.find((h) => h.id === item.id);
    if (!hit) return [];
    const card = hitCard(hit);
    card.classList.add('popular');
    card.querySelector('.project-meta')?.prepend(friendsBadge('content', item));
    return [card];
  });
  popularSection(box, `content|${type}|${source}`, cards, 'project-list');
}

let popularServerRequest = 0;
/** Popular servers' pings asked from here (a server not on the list is pinged by nobody else). */
const popularPinging = new Set<string>();

/** A popular server as the list knows it, or what we know: its address and name. */
function popularListed(p: PopularServer): ListedServer {
  return servers.find((x) => serverKey(x.ip) === p.address) ?? {
    id: '', name: p.name ?? p.address, ip: p.address, description: '', motdHtml: [], motdClean: [t('Serwer, na którym grają znajomi.')], modes: [], versions: [],
    votes: 0, online: true, playersOnline: 0, playersMax: 0, hasIcon: false, promoted: false, featured: false,
  };
}

/** The list's card with the friends' tag (its own data attribute, so the list's pings do not replace it). */
function popularServerCard(p: PopularServer): HTMLElement {
  const s = popularListed(p);
  const card = serverCard(s);
  delete card.dataset.ip;
  card.dataset.popularIp = s.ip;
  card.classList.add('popular');
  card.querySelector('.server-title')?.append(friendsBadge('server', p));
  const ping = pings.get(s.ip);
  if (!ping?.result && !ping?.error && !popularPinging.has(s.ip)) {
    popularPinging.add(s.ip);
    api.pingServer(s.ip).then((result: PingResult | { offline: string }) => {
      pings.set(s.ip, 'offline' in result ? { at: Date.now(), error: result.offline } : { at: Date.now(), result });
    }, (err: unknown) => pings.set(s.ip, { at: Date.now(), error: errorText(err) })).finally(() => {
      popularPinging.delete(s.ip);
      document.querySelector<HTMLElement>(`.server[data-popular-ip="${CSS.escape(s.ip)}"]`)?.replaceWith(popularServerCard(p));
    });
  }
  return card;
}

/** Servers friends played on lately, above the list (not while searching). */
async function renderPopularServers() {
  const request = ++popularServerRequest;
  const box = $('#friends-popular-servers');
  if ($<HTMLInputElement>('#servers-search').value.trim()) return popularSection(box, '', [], '');
  const data = await popular.get();
  if (request !== popularServerRequest) return;
  popularSection(box, 'servers', (data?.servers ?? []).map(popularServerCard), 'server-list');
}

/** Mods and Worlds work on the profile picked in Profiles; their (hidden) pickers follow it. */
function renderContentProfiles() {
  for (const id of ['#content-profile', '#worlds-profile']) {
    const sel = $<HTMLSelectElement>(id);
    fillSelect(sel, store.profiles.map((p) => ({ value: p.id, label: p.name })), editingId ?? store.settings.selectedProfileId ?? '');
  }
}

/** Switches between Modrinth and CurseForge (the page's texts and the search follow). */
function setContentSource(source: Source) {
  contentSource = source;
  document.querySelectorAll<HTMLButtonElement>('#content-source button').forEach((x) => x.classList.toggle('active', x.dataset.source === source));
  const site = $<HTMLAnchorElement>('#content-site');
  site.href = source === 'curseforge' ? 'https://www.curseforge.com/minecraft' : 'https://modrinth.com';
  site.textContent = source === 'curseforge' ? 'CurseForge' : 'Modrinth';
  $<HTMLInputElement>('#content-search').placeholder = source === 'curseforge' ? t('Szukaj na CurseForge…') : t('Szukaj na Modrinth…');
  showOrSearch();
}
document.querySelectorAll<HTMLButtonElement>('#content-source button').forEach((b) =>
  b.addEventListener('click', () => b.dataset.source !== contentSource && setContentSource(b.dataset.source as Source)));

// ---------- files to download by hand (CurseForge authors who keep them on their site) ----------

let manualFiles: ManualFile[] = [];

async function refreshManual() {
  const profileId = contentProfileId();
  if (!profileId) return;
  manualFiles = (await api.manualFiles(profileId).catch(() => [])) ?? [];
  const bar = $('#manual-bar');
  bar.classList.toggle('hidden', !manualFiles.length);
  $('#manual-text').replaceChildren(el('i', { className: 'fa-solid fa-hand-pointer' }),
    t('Plików do pobrania ręcznie ze strony CurseForge: {0}', manualFiles.length));
}

/**
 * The "blocked files" dialog, like Prism Launcher's: the files with their download links and
 * SHA-1, found live in the watched folders (or dropped on the dialog); OK copies them into the profile.
 */
type ManualStatus = { profileId: string; files: (ManualFile & { foundAt?: string })[]; folders: string[] };
let manualState: ManualStatus | undefined;
/** Shown under the list after a drop that matched nothing. */
let manualHint = '';

function setManualTab(tab: 'files' | 'folders') {
  document.querySelectorAll<HTMLButtonElement>('#manual-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('#manual-pane-files').classList.toggle('hidden', tab !== 'files');
  $('#manual-pane-folders').classList.toggle('hidden', tab !== 'folders');
}

function renderManual() {
  const s = manualState;
  if (!s) return;
  $('#manual-list').replaceChildren(...s.files.map((f) => {
    const link = el('a', { className: 'manual-link', href: f.url, target: '_blank', textContent: f.url });
    const folder = el('button', { type: 'button' }, el('i', { className: 'fa-regular fa-folder-open' }), f.folder);
    folder.title = t('Otwórz folder {0} tego profilu', f.folder);
    folder.addEventListener('click', () => guard(() => api.openProfileFolder(s.profileId, f.folder)));
    const state = f.foundAt
      ? el('div', { className: 'manual-state' }, el('i', { className: 'fa-solid fa-circle-check' }), t('Znaleziono w {0}', f.foundAt))
      : el('div', { className: 'manual-state' }, el('i', { className: 'fa-regular fa-hourglass-half' }), t('Jeszcze nie znaleziono'));
    return el('div', { className: `version-row manual-row${f.foundAt ? ' found' : ''}` },
      el('div', {},
        el('b', { textContent: f.title }),
        el('div', { className: 'version-meta' }, el('span', { textContent: f.fileName }), el('span', { textContent: `→ ${f.folder}/` })),
        link,
        el('div', { className: 'manual-hash', textContent: f.sha1 ? `SHA-1: ${f.sha1}` : t('Bez sumy SHA-1: plik zostanie rozpoznany po nazwie') }),
        state),
      el('div', { className: 'actions' }, folder));
  }));
  const found = s.files.filter((f) => f.foundAt).length;
  const all = found === s.files.length;
  const summary = $('#manual-summary');
  summary.classList.toggle('done', all && s.files.length > 0);
  if (!s.files.length) summary.replaceChildren(t('Wszystkie pliki są na miejscu.'));
  else if (all) summary.replaceChildren(el('i', { className: 'fa-solid fa-circle-check' }), t('Wszystkie modyfikacje zostały znalezione'));
  else summary.replaceChildren(t('Znaleziono {0} z {1}. Brakujące pliki pobierz ze strony CurseForge.', found, s.files.length));
  if (manualHint) summary.append(el('div', { className: 'muted', textContent: manualHint }));
  $<HTMLButtonElement>('#manual-open-missing').disabled = all;

  $('#manual-folders').replaceChildren(...s.folders.map((dir) => {
    const remove = el('button', { type: 'button', className: 'icon-btn', title: t('Przestań obserwować') }, el('i', { className: 'fa-solid fa-trash' }));
    remove.addEventListener('click', () => guard(async () => {
      await api.manualRemoveFolder(dir);
      if (manualState) manualState = { ...manualState, folders: await api.manualFolders() };
      renderManual();
    }));
    return el('div', { className: 'version-row' }, el('div', { className: 'manual-folder' }, el('i', { className: 'fa-regular fa-folder' }), ` ${dir}`), el('div', { className: 'actions' }, remove));
  }));
  if (!s.folders.length) $('#manual-folders').replaceChildren(el('p', { className: 'muted', textContent: t('Żaden folder nie jest obserwowany: przeciągnij pobrane pliki na okno albo dodaj folder.') }));
}

/** Opens the dialog for a profile's missing files (watching its folders until it closes). */
async function openManual(profileId: string) {
  manualHint = '';
  setManualTab('files');
  const status: ManualStatus | undefined = await guard(() => api.manualOpen(profileId));
  if (!status?.files.length) {
    api.manualClose();
    return refreshManual();
  }
  manualState = status;
  renderManual();
  $('#manual-modal').classList.remove('hidden');
}
/** After installing a pack or a project: the dialog when its authors keep files on CurseForge. */
async function offerManual(profileId?: string) {
  if (!profileId) return;
  const files: ManualFile[] = (await api.manualFiles(profileId).catch(() => [])) ?? [];
  if (files.length) await openManual(profileId);
}
function closeManual() {
  $('#manual-modal').classList.add('hidden');
  manualState = undefined;
  api.manualClose();
  refreshManual();
}

api.on('manual:status', (s: ManualStatus) => {
  if (!manualState || s.profileId !== manualState.profileId) return;
  manualState = s;
  renderManual();
});
document.querySelectorAll<HTMLButtonElement>('#manual-tabs button').forEach((b) => b.addEventListener('click', () => setManualTab(b.dataset.tab as 'files' | 'folders')));
$('#manual-show').addEventListener('click', () => openManual(contentProfileId()));
$('#manual-close').addEventListener('click', closeManual);
$('#manual-cancel').addEventListener('click', closeManual);
$('#manual-modal').addEventListener('click', (e) => e.target === e.currentTarget && closeManual());
$('#manual-open-missing').addEventListener('click', () => guard(() => api.manualOpenMissing()));
$('#manual-add-folder').addEventListener('click', () => guard(async () => {
  const folders: string[] = await api.manualAddFolder();
  if (manualState) manualState = { ...manualState, folders };
  renderManual();
}));
$('#manual-ok').addEventListener('click', () => guard(async () => {
  const res: { copied: number; left: number } = await api.manualAccept();
  const profileId = manualState?.profileId;
  $('#manual-modal').classList.add('hidden');
  manualState = undefined;
  // everything there: now the profile can be played
  const play = !res.left && profileId ? { label: t('Graj teraz'), run: () => {
    store.settings.selectedProfileId = profileId;
    renderPlay();
    startGame();
  } } : undefined;
  if (res.copied) toast(res.left ? t('Skopiowano do profilu: {0}. Brakuje jeszcze: {1}.', res.copied, res.left) : t('Skopiowano do profilu: {0}. Wszystkie pliki są na miejscu.', res.copied), false, play);
  await refreshInstalled();
  refreshManual();
}));
$('#manual-dismiss').addEventListener('click', () => guard(async () => {
  const profileId = manualState?.profileId ?? contentProfileId();
  closeManual();
  await api.dismissManualFiles(profileId);
  refreshManual();
}));
// downloaded files dropped anywhere on the dialog
{
  const box = $('#manual-modal');
  let depth = 0;
  const overlay = (on: boolean) => $('#manual-drop').classList.toggle('hidden', !on);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  box.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    overlay(true);
  });
  box.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
  });
  box.addEventListener('dragleave', () => {
    if (--depth <= 0) (depth = 0), overlay(false);
  });
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    overlay(false);
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length || !manualState) return;
    const before = manualState.files.filter((f) => f.foundAt).length;
    guard(async () => {
      const status: ManualStatus | undefined = await api.manualDrop(files);
      if (!status) return;
      manualState = status;
      const after = status.files.filter((f) => f.foundAt).length;
      manualHint = after > before ? '' : t('Upuszczone pliki nie pasują do żadnego z brakujących (inna suma SHA-1 lub nazwa).');
      renderManual();
    });
  });
}
// the player comes back from the browser with the file in place: the list shrinks
window.addEventListener('focus', () => manualFiles.length && refreshManual());

document.querySelectorAll<HTMLButtonElement>('#content-type button').forEach((b) =>
  b.addEventListener('click', () => {
    contentType = b.dataset.type!;
    document.querySelectorAll('#content-type button').forEach((x) => x.classList.toggle('active', x === b));
    $<HTMLInputElement>('#installed-search').value = '';
    showOrSearch();
  }));
document.querySelectorAll<HTMLButtonElement>('#content-tab button').forEach((b) =>
  b.addEventListener('click', () => {
    contentTab = b.dataset.tab!;
    document.querySelectorAll('#content-tab button').forEach((x) => x.classList.toggle('active', x === b));
    animateFrom = 0;
    renderContent();
    if (contentTab === 'installed') {
      checkContentUpdates();
      runModCheck();
    }
  }));
let searchTimer: number | undefined;
$('#content-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => searchContent(), 300);
});
$('#installed-search').addEventListener('input', () => renderContent());
$('#select-all').addEventListener('click', () => {
  selectedItems = selectAllVisible(shownOrder, selectedItems);
  syncSelection();
});
$('#select-none').addEventListener('click', () => {
  selectedItems = new Set();
  syncSelection();
});
$('#select-enable').addEventListener('click', () => busy($<HTMLButtonElement>('#select-enable'), () => enableItems(selectionShown())));
$('#select-disable').addEventListener('click', () => busy($<HTMLButtonElement>('#select-disable'), () => disableItems(selectionShown())));
$('#select-remove').addEventListener('click', () => removeItems(selectionShown()));
$('#select-update').addEventListener('click', () => {
  const picked = selectionShown();
  busy($<HTMLButtonElement>('#select-update'), () => applyUpdates(updatesHere().filter((u) => picked.some((i) => i.type === u.type && i.filename === u.filename))));
});
/** Ctrl+A in the Installed list ticks every visible row; Escape clears the ticks. */
document.addEventListener('keydown', (e) => {
  const list = $('#content-list');
  if (contentTab !== 'installed' || !list.offsetParent || document.querySelector('.modal:not(.hidden)')) return;
  const typing = e.target instanceof HTMLElement && (e.target.matches('input:not([type=checkbox]), textarea, select') || e.target.isContentEditable);
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && shownOrder.length) {
    e.preventDefault();
    selectedItems = selectAllVisible(shownOrder, selectedItems);
    syncSelection();
  } else if (e.key === 'Escape' && selectionShown().length) {
    selectedItems = new Set();
    syncSelection();
  }
});
$('#content-more').addEventListener('click', () => searchContent(true));
$('#content-profile').addEventListener('change', () => openContentPane());
$('#modpack-import').addEventListener('click', () => busy($<HTMLButtonElement>('#modpack-import'), () => api.importModpack().then(offerManual, () => undefined), 'Importuję…'));
/**
 * The Mods pane opened, or its profile changed: installed list and search for that profile.
 * Results already shown for it stay as they are; ones seen a moment ago come back at once (showOrSearch).
 */
function openContentPane() {
  renderContentProfiles();
  refreshInstalled(true);
  if (searchKey() !== searchedKey || (!contentHits.length && !contentLoading)) showOrSearch();
}

// ---------- Odkrywaj: the same browser on a page of its own, for any profile ----------

const contentPane = document.querySelector<HTMLElement>('.profile-pane[data-pane="content"]')!;
const contentHome = contentPane.parentElement!;
const contentAfter = contentPane.nextSibling;

function openDiscover() {
  const sel = $<HTMLSelectElement>('#discover-profile');
  fillSelect(sel, store.profiles.map((p) => ({ value: p.id, label: p.name })), sel.value || store.settings.selectedProfileId || store.profiles[0]?.id || '');
  renderDiscoverTarget();
  if (!discovering) {
    discovering = true;
    $('#discover-body').append(contentPane);
    contentPane.classList.remove('hidden');
    // "instalowane do tego profilu" goes under the page's title, next to the profile's tile it is about
    const sub = contentPane.querySelector('.sub');
    if (sub) $('.discover-title').append(sub);
  }
  // the same list serves a profile's own Mods tab: other results there mean searching again here
  openContentPane();
}

/** The target profile as a tile (its icon, name, version and play time), opening the list of profiles. */
function renderDiscoverTarget() {
  picker($<HTMLSelectElement>('#discover-profile'), store.profiles.map((p) => ({
    value: p.id, label: p.name, img: profileIconUrl(p), pixelated: p.icon !== 'custom',
    sub: [profileLabel(p), p.playTimeMs ? fmtPlaytime(p.playTimeMs) : ''].filter(Boolean).join(' · '),
  })), t('Brak profili'), true);
}

/** Back in Profiles: the browser goes home, shown only when its pane is the open one. */
function closeDiscover() {
  if (!discovering) return;
  discovering = false;
  contentHome.insertBefore(contentPane, contentAfter);
  const sub = $('.discover-title').querySelector('.sub');
  if (sub) contentPane.prepend(sub);
  contentPane.classList.toggle('hidden', profilePane !== 'content');
  if (profilePane === 'content') openContentPane();
}

document.querySelectorAll<HTMLButtonElement>('.nav').forEach((b) =>
  b.addEventListener('click', () => (b.dataset.view === 'discover' ? openDiscover() : closeDiscover())));
$('#discover-profile').addEventListener('change', () => {
  renderDiscoverTarget();
  openContentPane();
});

// ---------- worlds, backups, screenshots ----------

interface WorldInfo { folder: string; name: string; gameMode: string; hardcore: boolean; version?: string; lastPlayed: number; sizeBytes: number; icon?: string }
interface Backup { file: string; world: string; createdAt: number; sizeBytes: number }
interface Screenshot { file: string; name: string; createdAt: number; sizeBytes: number }

let worldsTab = 'worlds';
const worldsProfileId = () => $<HTMLSelectElement>('#worlds-profile').value;
const media = (file: string) => `slash-media://local/?path=${encodeURIComponent(file)}`;
const fmtDate = (ms: number) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
const fmtSize = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= MB ? `${(b / MB).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;

function iconButton(icon: string, title: string, onClick: () => void, extra = '') {
  const b = el('button', { className: `icon-btn ${extra}`.trim(), title }, el('i', { className: icon }));
  b.addEventListener('click', onClick);
  return b;
}

const profileFiles = createProfileFiles({
  api, toast, guard, busy, fmtSize, fmtDate, projectIcon,
  profileName: (id) => store.profiles.find((p) => p.id === id)?.name ?? '',
  worldIcon: (w) => {
    const img = el('img', { className: 'world-icon', alt: '' });
    img.src = w.icon ? media(w.icon) : 'logo.png';
    return img;
  },
  profileChanged: async () => {
    store = await api.getStore();
    render();
  },
  browseDatapacks: (profileId) => {
    openProfilePane('content', profileId);
    document.querySelector<HTMLButtonElement>('#content-type button[data-type="datapack"]')?.click();
  },
});
$('#snapshot-make').addEventListener('click', () => editingId && profileFiles.makeSnapshot(editingId, $<HTMLButtonElement>('#snapshot-make'), $('#snapshot-list')));
// a modpack update takes a snapshot: the list shows it once the update is done
api.on('task:done', (d: TaskDone) => d.profileId && d.profileId === editingId && profileFiles.renderSnapshots(d.profileId, $('#snapshot-list')));
$('#world-import').addEventListener('click', async () => {
  if (await profileFiles.importWorld(worldsProfileId(), $<HTMLButtonElement>('#world-import'))) renderWorlds();
});

// trimming clips and sharing screenshots and clips by link (mediaTools.ts)
const mediaTools = createMediaTools({ api, guard, toast, refresh: () => renderWorlds() });
/** A clip being made into a WebM in the background: a percentage on its card, the list again once done. */
function showConversion(st: ConvertState) {
  if (st.part) return;
  const label = document.querySelector<HTMLElement>(`.clip-converting[data-file="${CSS.escape(st.file)}"]`);
  if (st.state === 'done') {
    if (label || worldsTab === 'clips') renderWorlds();
    return;
  }
  if (!label) return;
  label.classList.toggle('hidden', st.state === 'failed');
  label.textContent = st.state === 'queued' ? t('Czeka na zamianę na WebM…') : t('Zamieniam na WebM… {0}%', Math.round(st.progress * 100));
}
api.on('clips:convert', showConversion);
const myLinksButton = () => {
  const b = el('button', { type: 'button', className: 'media-links-open' }, el('i', { className: 'fa-solid fa-link' }), t(' Moje linki'));
  b.addEventListener('click', () => mediaTools.openMine());
  return b;
};

/** What each tab of each profile showed last (as JSON): coming back to it shows it at once. */
const worldsKept = new Map<string, string>();
/** What the box shows now: the tab's key and its JSON. */
let worldsShown = '';

async function renderWorlds() {
  const box = $('#worlds-content');
  const profileId = worldsProfileId();
  if (!profileId) return;
  const tab = worldsTab;
  const key = `${profileId}|${tab}`;
  $('#world-import').classList.toggle('hidden', tab !== 'worlds');
  // seen before: there at once as it was (no placeholders, no appearing again), redrawn only if it changed
  const kept = worldsKept.get(key);
  if (kept === undefined) {
    box.replaceChildren(tab === 'screenshots' ? el('div', { className: 'shots' }, ...skeletons('shot', 6)) : el('div', { className: 'project-list' }, ...skeletons('project', 3)));
    worldsShown = '';
  } else if (worldsShown !== `${key}|${kept}`) {
    drawWorlds(profileId, tab, JSON.parse(kept), false);
    worldsShown = `${key}|${kept}`;
  }
  const list: unknown[] = (await guard(() => (tab === 'worlds' ? api.listWorlds(profileId) : tab === 'backups' ? api.listBackups(profileId)
    : tab === 'clips' ? api.listClips(profileId) : api.listScreenshots(profileId)))) ?? [];
  if (profileId !== worldsProfileId() || tab !== worldsTab) return;
  const json = JSON.stringify(list);
  worldsKept.set(key, json);
  if (worldsShown === `${key}|${json}`) return;
  drawWorlds(profileId, tab, list, kept === undefined);
  worldsShown = `${key}|${json}`;
}

function drawWorlds(profileId: string, tab: string, list: unknown[], animate: boolean) {
  const box = $('#worlds-content');
  if (tab === 'worlds') {
    const worlds = list as WorldInfo[];
    box.replaceChildren(el('div', { className: 'project-list' }, ...worlds.map((w) => {
      const icon = el('img', { className: 'world-icon', alt: '' });
      icon.src = w.icon ? media(w.icon) : 'logo.png';
      const play = el('button', { className: 'primary' }, el('i', { className: 'fa-solid fa-play' }), 'Graj');
      play.addEventListener('click', () => {
        store.settings.selectedProfileId = profileId;
        renderPlay();
        startGame(undefined, w.folder);
      });
      const bench = el('button', { className: 'icon-btn', title: t('Benchmark w tym świecie') }, el('i', { className: 'fa-solid fa-gauge-high' }));
      bench.setAttribute('aria-label', t('Benchmark w tym świecie'));
      bench.addEventListener('click', () => {
        store.settings.selectedProfileId = profileId;
        renderPlay();
        startGame(undefined, w.folder, true);
      });
      const backup = el('button', {}, el('i', { className: 'fa-solid fa-box-archive' }), 'Kopia');
      backup.addEventListener('click', async () => {
        const b = await busy(backup, () => guard(() => api.backupWorld(profileId, w.folder)), 'Zapisuję…');
        if (b) toast(t('Zapisano kopię „{0}” ({1})', w.name, fmtSize(b.sizeBytes)));
      });
      const card = el('div', { className: 'project' }, icon,
        el('div', { className: 'project-main' },
          el('b', {}, w.name, el('small', { textContent: w.folder !== w.name ? w.folder : '' })),
          el('div', { className: 'project-meta' },
            el('span', { textContent: w.hardcore ? 'Hardcore' : w.gameMode }),
            el('span', { textContent: w.version ? t('Minecraft {0}', w.version) : '' }),
            el('span', { textContent: fmtSize(w.sizeBytes) }),
            el('span', { textContent: t('Grano: {0}', fmtDate(w.lastPlayed)) }))),
        el('div', { className: 'project-actions' }, play, bench, backup));
      card.lastElementChild!.append(...profileFiles.worldButtons(profileId, w, card));
      return card;
    })));
    if (!worlds.length) box.replaceChildren(el('p', { className: 'muted', textContent: 'Ten profil nie ma jeszcze żadnych światów.' }));
  } else if (tab === 'backups') {
    const backups = list as Backup[];
    box.replaceChildren(el('div', { className: 'project-list' }, ...backups.map((b) => {
      const restore = el('button', {}, el('i', { className: 'fa-solid fa-clock-rotate-left' }), 'Przywróć');
      restore.addEventListener('click', async () => {
        const name = await busy(restore, () => guard(() => api.restoreBackup(profileId, fileName(b.file))), 'Przywracam…');
        if (name) toast(t('Przywrócono jako „{0}”', name));
      });
      return el('div', { className: 'project' },
        el('img', { src: 'logo.png', alt: '' }),
        el('div', { className: 'project-main' },
          el('b', { textContent: b.world }),
          el('div', { className: 'project-meta' }, el('span', { textContent: fmtDate(b.createdAt) }), el('span', { textContent: fmtSize(b.sizeBytes) }))),
        el('div', { className: 'project-actions' }, restore,
          iconButton('fa-regular fa-folder-open', 'Pokaż w folderze', () => api.revealFile(b.file)),
          iconButton('fa-solid fa-trash', 'Usuń', async () => {
            if (await ask(t('Usunąć kopię z {0}?', fmtDate(b.createdAt)), t('Usuń'), { danger: true, okIcon: 'fa-trash' })) guard(() => api.deleteBackup(profileId, fileName(b.file))).then(renderWorlds);
          }, 'danger')));
    })));
    if (!backups.length) box.replaceChildren(el('p', { className: 'muted', textContent: 'Brak kopii. Utworzysz je przyciskiem „Kopia” przy świecie.' }));
  } else if (tab === 'clips') {
    const clips = list as Screenshot[];
    box.replaceChildren(el('div', { className: 'project-list' }, ...clips.map((c) => {
      const webm = /\.webm$/i.test(c.name);
      const avi = /\.avi$/i.test(c.name);
      const play = el('button', { className: 'primary' }, el('i', { className: 'fa-solid fa-play' }), t(' Odtwórz'));
      // a WebM plays in the launcher (not every system has a player for it); an older AVI in the system's player
      play.addEventListener('click', () => (webm ? mediaTools.openPlayer(c) : api.openFile(c.file)));
      // an AVI being made into a WebM: how far it got, under its name
      const converting = el('span', { className: 'clip-converting hidden' });
      converting.dataset.file = c.file;
      const card = el('div', { className: 'project' },
        el('div', { className: 'clip-icon' }, el('i', { className: 'fa-solid fa-film' })),
        el('div', { className: 'project-main' },
          el('b', {}, c.name.replace(/\.(avi|mp4|webm)$/i, ''), avi ? el('small', { className: 'clip-kind', textContent: 'AVI', title: t('Starszy klip: Discord go nie odtworzy. Zamień go na WebM.') }) : ''),
          el('div', { className: 'project-meta' }, el('span', { textContent: fmtDate(c.createdAt) }), el('span', { textContent: fmtSize(c.sizeBytes) }), converting)),
        el('div', { className: 'project-actions' }, play,
          // WebM: cut (encoded again) and shared; the game's own AVI also made into a WebM
          ...(webm || avi ? [iconButton('fa-solid fa-scissors', t('Przytnij'), () => mediaTools.openTrim(profileId, c))] : []),
          ...(avi ? [iconButton('fa-brands fa-discord', t('Zamień na WebM (Discord)'), () => mediaTools.convertClip(profileId, c))] : []),
          ...(webm || avi ? [iconButton('fa-solid fa-share-nodes', t('Udostępnij linkiem'), () => mediaTools.shareFile(profileId, 'clips', c.name), 'feature-media')] : []),
          iconButton('fa-regular fa-folder-open', t('Pokaż w folderze'), () => api.revealFile(c.file)),
          iconButton('fa-solid fa-trash', t('Usuń'), async () => {
            if (await ask(t('Usunąć ten klip?'), t('Usuń'), { danger: true, okIcon: 'fa-trash' })) guard(() => api.deleteClip(profileId, c.name)).then(renderWorlds);
          }, 'danger')));
      // dragged out of the launcher as a file, e.g. into a Discord chat
      card.draggable = true;
      card.title = t('Przeciągnij, żeby wrzucić plik np. do Discorda');
      card.addEventListener('dragstart', (e) => {
        e.preventDefault();
        api.dragFile(c.file);
      });
      return card;
    })));
    void api.clipConversions().then((list: ConvertState[]) => list.forEach(showConversion)).catch(() => {});
    if (!clips.length) box.replaceChildren(el('p', { className: 'muted', textContent: t('Brak klipów. Włącz „Klipy” w ustawieniach HUD w grze (Prawy Shift), a F8 zapisze ostatnie sekundy gry.') }));
    box.prepend(myLinksButton());
  } else {
    const shots = list as Screenshot[];
    box.replaceChildren(el('div', { className: 'shots' }, ...shots.map((sh) => {
      const img = el('img', { alt: sh.name, loading: 'lazy' });
      img.src = media(sh.file);
      img.addEventListener('click', () => api.openFile(sh.file));
      return el('div', { className: 'shot' }, img,
        el('div', {}, el('span', { textContent: fmtDate(sh.createdAt) }),
          iconButton('fa-solid fa-share-nodes', t('Udostępnij linkiem'), () => mediaTools.shareFile(profileId, 'screenshots', sh.name), 'feature-media'),
          iconButton('fa-regular fa-folder-open', 'Pokaż w folderze', () => api.revealFile(sh.file)),
          iconButton('fa-solid fa-trash', 'Usuń', async () => {
            if (await ask(t('Usunąć ten zrzut ekranu?'), t('Usuń'), { danger: true, okIcon: 'fa-trash' })) guard(() => api.deleteScreenshot(profileId, sh.name)).then(renderWorlds);
          }, 'danger')));
    })));
    if (!shots.length) box.replaceChildren(el('p', { className: 'muted', textContent: 'Brak zrzutów. W grze zrobisz je klawiszem F2.' }));
    box.prepend(myLinksButton());
  }
  // the last child: the gallery tabs put the "My links" button before the list
  const listEl = box.lastElementChild;
  if (animate && listEl) appear(listEl.children.length ? [...listEl.children] : [listEl]);
}

document.querySelectorAll<HTMLButtonElement>('#worlds-tab button').forEach((b) =>
  b.addEventListener('click', () => {
    worldsTab = b.dataset.tab!;
    document.querySelectorAll('#worlds-tab button').forEach((x) => x.classList.toggle('active', x === b));
    renderWorlds();
  }));
$('#worlds-profile').addEventListener('change', renderWorlds);

// ---------- news (Mojang patch notes) ----------

interface NewsItem { id: string; title: string; version: string; type: string; date: string; imageUrl?: string; text: string }

const NEWS_PAGE = 9;
let newsItems: NewsItem[] = [];
let newsTotal = 0;
let newsFilter = 'all';
let newsLoading = false;

function newsCard(n: NewsItem): HTMLElement {
  const img = el('img', { alt: '', loading: 'lazy' });
  if (n.imageUrl) img.src = n.imageUrl;
  // a real button: keyboard- and screen-reader-friendly
  const card = el('button', { type: 'button', className: 'news-card', title: 'Kliknij, aby przeczytać' }, img,
    el('div', {},
      el('span', { className: `tag ${n.type}`, textContent: n.type === 'snapshot' ? 'Snapshot' : 'Wydanie' }),
      el('b', { textContent: n.title }),
      el('small', { textContent: new Date(n.date).toLocaleDateString(locale(), { dateStyle: 'long' }) }),
      el('p', { textContent: n.text })));
  card.addEventListener('click', () => openArticle(n));
  return card;
}

/**
 * The news seen in this run, by filter: switching Wszystkie/Wydania/Snapshoty back and forth shows them
 * at once; after a while the first page is asked again quietly and redrawn only if it changed.
 */
const newsKept = new Map<string, { items: NewsItem[]; total: number; at: number }>();
const NEWS_FRESH_MS = 5 * 60_000;

function newsMoreButton(grid: HTMLElement) {
  if (newsItems.length >= newsTotal) return;
  const btn = el('button', { className: 'more', type: 'button' }, el('i', { className: 'fa-solid fa-chevron-down' }), ` ${t('Pokaż więcej ({0})', newsTotal - newsItems.length)}`);
  btn.addEventListener('click', () => loadNews(true));
  grid.append(btn);
}

/** The news as kept for the filter picked: simply there, without placeholders or appearing one by one. */
function showKeptNews() {
  const kept = newsKept.get(newsFilter);
  if (!kept) {
    void loadNews();
    return;
  }
  newsItems = kept.items;
  newsTotal = kept.total;
  const grid = $('#news');
  grid.replaceChildren(...newsItems.map(newsCard));
  newsMoreButton(grid);
  if (Date.now() - kept.at > NEWS_FRESH_MS) void loadNews(false, true);
}

/** Loads the first page of news (or the next one with `more`); `quiet` keeps what is shown until the answer differs. */
async function loadNews(more = false, quiet = false) {
  if (newsLoading) return;
  newsLoading = true;
  const grid = $('#news');
  const filter = newsFilter;
  const offset = more ? newsItems.length : 0;
  const placeholders = quiet ? [] : skeletons('news', more ? 3 : 6);
  if (more) {
    grid.querySelector('.more')?.remove();
    grid.querySelector('.news-failed')?.remove();
    grid.append(...placeholders);
  } else if (!quiet) {
    grid.replaceChildren(...placeholders);
  }
  try {
    const page: { items: NewsItem[]; total: number } = await api.listNews(offset, NEWS_PAGE, filter);
    if (quiet) {
      const kept = newsKept.get(filter);
      const same = kept && kept.total === page.total && JSON.stringify(kept.items.slice(0, page.items.length)) === JSON.stringify(page.items);
      if (same) {
        kept.at = Date.now();
        return;
      }
      newsKept.set(filter, { items: page.items, total: page.total, at: Date.now() });
      if (filter === newsFilter) showKeptNews();
      return;
    }
    newsItems = more ? [...newsItems, ...page.items] : page.items;
    newsTotal = page.total;
    newsKept.set(filter, { items: newsItems, total: newsTotal, at: Date.now() });
    placeholders.forEach((p) => p.remove());
    grid.append(...appear(page.items.map(newsCard)));
    newsMoreButton(grid);
  } catch {
    // a quiet refresh that failed leaves the news shown as they are
    if (quiet) return;
    placeholders.forEach((p) => p.remove());
    // what failed can be tried again: the first page, or the next one under those already shown
    const retry = el('button', { type: 'button' }, el('i', { className: 'fa-solid fa-rotate-right' }), ` ${t('Spróbuj ponownie')}`);
    retry.addEventListener('click', () => loadNews(more));
    const failed = el('div', { className: 'news-failed' }, el('p', { className: 'muted', textContent: t('Nie udało się pobrać nowości.') }), retry);
    if (more) grid.append(failed);
    else grid.replaceChildren(failed);
  } finally {
    newsLoading = false;
  }
}

document.querySelectorAll<HTMLButtonElement>('#news-filter button').forEach((b) =>
  b.addEventListener('click', () => {
    if (newsLoading) return;
    newsFilter = b.dataset.filter!;
    document.querySelectorAll('#news-filter button').forEach((x) => x.classList.toggle('active', x === b));
    showKeptNews();
  }));

const ARTICLE_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'CODE', 'B', 'STRONG', 'I', 'EM', 'BR', 'A', 'BLOCKQUOTE']);

/**
 * Rebuilds Mojang's article HTML from an inert DOMParser document, keeping only
 * simple text tags. Nothing from the source (attributes, scripts, styles) is copied,
 * except https links, which open in the system browser.
 */
function sanitizeArticle(html: string): DocumentFragment {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const copy = (node: Node, into: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        into.appendChild(document.createTextNode(child.textContent ?? ''));
      } else if (child instanceof Element) {
        if (!ARTICLE_TAGS.has(child.tagName)) {
          copy(child, into); // unknown wrapper: keep its text
          continue;
        }
        const out = document.createElement(child.tagName.toLowerCase());
        if (child.tagName === 'A') {
          const href = child.getAttribute('href') ?? '';
          if (/^https:\/\//.test(href)) {
            out.setAttribute('href', href);
            out.addEventListener('click', (e) => {
              e.preventDefault();
              window.open(href, '_blank');
            });
          }
        }
        copy(child, out);
        into.appendChild(out);
      }
    }
  };
  const frag = document.createDocumentFragment();
  copy(doc.body, frag);
  return frag;
}

async function openArticle(n: NewsItem) {
  const img = $<HTMLImageElement>('#news-image');
  img.classList.toggle('hidden', !n.imageUrl);
  if (n.imageUrl) img.src = n.imageUrl;
  $('#news-tag').className = `tag ${n.type}`;
  $('#news-tag').textContent = n.type === 'snapshot' ? 'Snapshot' : 'Wydanie';
  $('#news-title').textContent = n.title;
  $('#news-date').textContent = new Date(n.date).toLocaleDateString(locale(), { dateStyle: 'long' });
  $('#news-body').replaceChildren(el('p', { className: 'muted', textContent: 'Ładowanie…' }));
  $('#news-modal').classList.remove('hidden');
  const article = await guard(() => api.newsArticle(n.id));
  if (article) $('#news-body').replaceChildren(sanitizeArticle(article.body));
}

function closeArticle() {
  $('#news-modal').classList.add('hidden');
}
$('#news-close').addEventListener('click', closeArticle);
$('#news-modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeArticle();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeArticle();
});

/** News while idle, the game log once a launch starts. */
function showLog(show: boolean) {
  void setPlayTab(show ? 'console' : newsTab);
}

// ---------- skin preview ----------

let skinViewer: SkinViewer | undefined;
let skinAccountId: string | undefined;

async function renderSkin() {
  const account = store.accounts.find((a) => a.id === store.settings.selectedAccountId) ?? store.accounts[0];
  $('.skin-card').classList.toggle('hidden', !account);
  if (!account || account.id === skinAccountId) return;
  skinAccountId = account.id;
  // the model goes back to the account's own skin: a picked file left without "Zapisz skin" must not be saved for this one later
  forgetPendingSkin();
  $('#skin-name').textContent = account.name;
  $('#skin-note').textContent = 'Ładowanie skina…';
  $('#skin-stage').classList.add('loading');
  if (!skinViewer) {
    skinViewer = new SkinViewer({ canvas: $<HTMLCanvasElement>('#skin-canvas'), width: 220, height: 300 });
    // the wheel scrolls the page; zoom has its own buttons
    skinViewer.controls.enableZoom = false;
    updateSkinRendering();
  }
  skinViewer.autoRotate = !motionReduced();
  skinViewer.autoRotateSpeed = 0.6;
  skinViewer.animation ??= new IdleAnimation();
  const skin = await guard(() => api.getSkin(account.id));
  if (skinAccountId !== account.id) return;
  if (!skin) {
    // forgotten, so the next render (another tab, the account picked again) tries once more
    skinAccountId = undefined;
    $('#skin-stage').classList.remove('loading');
    $('#skin-note').textContent = t('Nie udało się wczytać skina.');
    return;
  }
  await skinViewer.loadSkin(skin.dataUrl, { model: skin.model });
  skinViewer.playerObject.userData.pending = undefined;
  skinVariant = skin.model === 'slim' ? 'slim' : 'classic';
  document.querySelectorAll<HTMLButtonElement>('#skin-variant button').forEach((x) => x.classList.toggle('active', x.dataset.variant === skinVariant));
  loadSkinEditor(account);
  void renderOfflineSkin(account);
  $('#skin-stage').classList.remove('loading');
  stopCapeAnimation();
  if (skin.cape) await skinViewer.loadCape(skin.cape, { backEquipment: 'cape' });
  else skinViewer.resetCape();
  // a SlashClient cape is what other players see, so the preview wears it over the Mojang one
  // (from what loadSkinEditor is reading just now: no second request)
  void renderSlashCapes(false);
  $('#skin-back').classList.toggle('hidden', !skin.cape);
  $('#skin-back').replaceChildren(el('i', { className: 'fa-solid fa-feather' }), t(' Elytra'));
  const capeNote = skin.cape ? t(' Peleryna: {0}.', skin.capeSource ?? '') : '';
  const note = $('#skin-note');
  note.dataset.base = t(account.type === 'msa'
    ? 'Skin Twojego konta Minecraft.'
    : skin.slashSkin
      ? 'Konto offline: skin ustawiony dla graczy SlashClient. Gracze bez SlashClient zobaczą domyślny skin.'
    : skin.isDefault
      ? 'Konto offline nie ma własnego skina; w grze zobaczysz domyślny.'
      : 'Konto offline: to skin gracza premium o tym samym nicku. Na serwerach offline inni zobaczą domyślny skin.');
  note.dataset.cape = capeNote;
  note.textContent = note.dataset.base + capeNote;
}

/** The preview of a picked skin is over (cancelled, another account, a skin of the library): the file is forgotten, "Zapisz skin" goes. */
function forgetPendingSkin() {
  void api.dropPendingSkin().catch(() => undefined);
  if (skinViewer) skinViewer.playerObject.userData.pending = undefined;
  $('#skin-pending').classList.add('hidden');
  $('#skin-actions').classList.remove('hidden');
  if (!offlinePending) return;
  offlinePending = undefined;
  offlineVariant = offlineCurrent?.slim ? 'slim' : 'classic';
  showOfflineSkinState();
}

// cape ⇄ elytra, both drawn from the same cape texture
$('#skin-back').addEventListener('click', () => {
  if (!skinViewer?.playerObject.backEquipment) return;
  const elytra = skinViewer.playerObject.backEquipment === 'elytra';
  skinViewer.playerObject.backEquipment = elytra ? 'cape' : 'elytra';
  $('#skin-back').replaceChildren(el('i', { className: elytra ? 'fa-solid fa-feather' : 'fa-solid fa-flag' }), t(elytra ? ' Elytra' : ' Peleryna'));
});

// ---------- changing skin and cape (Microsoft accounts) ----------

interface OwnedCape { id: string; alias: string; active: boolean; texture?: string }
let capes: OwnedCape[] = [];
let skinVariant: 'classic' | 'slim' = 'classic';

/** Forgets the cached skin and head so the next render fetches the new look from Mojang. */
function refreshSkinCaches(accountId: string) {
  heads.delete(accountId);
  headRequests.delete(accountId);
  skinAccountId = undefined;
}

/** The cape the player picked in the grid ('' = no cape); saved only with "Apply". */
let chosenCape = '';

/** Cuts the front of a cape texture (10×16 pixels at 1,1) into a small canvas. */
/** Animated SlashClient capes and their frame count (img/capes/<id>_<n>.png), from the server's catalog. */
const capeFrames = new Map<string, number>();
const FRAME_MS = 150;
let capeTimer: ReturnType<typeof setInterval> | undefined;
/**
 * Counts what was put on the back: a cape still loading when something newer came (the menu drawn again
 * while the skin loads, as for an offline account) starts no frames. Before, its timer was left running
 * next to the newer one and the preview flicked between several capes.
 */
let capeTurn = 0;

/** Puts a cape on the preview; an animated one keeps turning its frames, as in the game. */
async function wearCape(id: string) {
  stopCapeAnimation();
  const turn = capeTurn;
  await skinViewer?.loadCape(`img/capes/${id}.png`, { backEquipment: 'cape' });
  const frames = capeFrames.get(id);
  if (!frames || turn !== capeTurn) return;
  // every frame loaded once and put on at once: loading each by its address as it comes up took a
  // moment, and a slower frame arriving after a newer one made the cape jump back (it stuttered)
  const images = await capeFrameImages(id, frames);
  if (turn !== capeTurn) return;
  let f = 0;
  capeTimer = setInterval(() => {
    if (turn !== capeTurn) return;
    if (!document.hidden) skinViewer?.loadCape(images[(f = (f + 1) % frames)], { backEquipment: 'cape' });
  }, FRAME_MS);
}

/** An animated cape's frames, loaded and decoded, kept for when it is worn again. */
const capeFrameCache = new Map<string, Promise<HTMLImageElement[]>>();
function capeFrameImages(id: string, frames: number): Promise<HTMLImageElement[]> {
  let ready = capeFrameCache.get(id);
  if (!ready) {
    ready = Promise.all(Array.from({ length: frames }, (_, f) => {
      const img = new Image();
      img.src = `img/capes/${id}_${f}.png`;
      return img.decode().then(() => img);
    }));
    // a frame that failed to load is tried again next time
    ready.catch(() => capeFrameCache.delete(id));
    capeFrameCache.set(id, ready);
  }
  return ready;
}

/** Anything else on the back stops an animated cape (and one still loading). */
function stopCapeAnimation() {
  clearInterval(capeTimer);
  capeTurn++;
}

/** A cape's tile: animated ones play their frames while the tile is on the page. */
function animatedCapeThumbnail(id: string): HTMLCanvasElement {
  const canvas = capeThumbnail(`img/capes/${id}.png`);
  const frames = capeFrames.get(id);
  if (!frames) return canvas;
  let f = 0;
  const timer = setInterval(() => {
    if (!canvas.isConnected && f > 0) return clearInterval(timer);
    if (document.hidden) return;
    f = (f + 1) % frames;
    const img = new Image();
    img.onload = () => {
      const scale = img.naturalWidth / 64;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, scale, scale, 10 * scale, 16 * scale, 0, 0, 10 * scale, 16 * scale);
    };
    img.src = `img/capes/${id}_${f}.png`;
  }, FRAME_MS);
  return canvas;
}

function capeThumbnail(texture: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 10;
  canvas.height = 16;
  const img = new Image();
  img.onload = () => {
    // capes are 64×32, HD ones (like SlashClient's, 4×) larger: the picture keeps all its pixels,
    // squeezing it into 10×16 turned the logo and the patterns into a smudge
    const scale = img.naturalWidth / 64;
    canvas.width = 10 * scale;
    canvas.height = 16 * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, scale, scale, 10 * scale, 16 * scale, 0, 0, 10 * scale, 16 * scale);
  };
  img.src = texture;
  return canvas;
}

function renderCapeGrid() {
  const activeId = capes.find((c) => c.active)?.id ?? '';
  const tile = (id: string, title: string, content: Node) => {
    const b = el('button', {
      type: 'button',
      className: `cape-choice${id === chosenCape ? ' selected' : ''}${id === activeId ? ' active' : ''}${id ? '' : ' none'}`,
      title,
    }, content);
    b.addEventListener('click', () => {
      chosenCape = id;
      // preview on the model before anything is saved
      const cape = capes.find((c) => c.id === id);
      if (cape?.texture) {
        stopCapeAnimation();
        skinViewer?.loadCape(cape.texture);
      }
      else skinViewer?.resetCape();
      renderCapeGrid();
    });
    return b;
  };
  $('#cape-grid').replaceChildren(
    tile('', t('Bez peleryny'), el('i', { className: 'fa-solid fa-ban' })),
    ...capes.map((c) => tile(c.id, c.alias, c.texture ? capeThumbnail(c.texture) : el('span', { textContent: c.alias.slice(0, 2) }))),
  );
  const chosen = capes.find((c) => c.id === chosenCape);
  $('#cape-name').textContent = (chosen ? chosen.alias : t('Bez peleryny')) + (chosenCape === activeId ? ` · ${t('ustawiona')}` : '');
  $('#cape-apply').classList.toggle('hidden', chosenCape === activeId);
}

// ---------- SlashClient cosmetics (seen by other players with the launcher) ----------

type Slot = 'cape' | 'wings' | 'elytra' | 'trail' | 'aura' | 'pet' | 'hat' | 'top' | 'kill' | 'suit' | 'shield' | 'weapon' | 'shoes' | 'hands' | 'face' | 'ears' | 'back' | 'tail' | 'ring' | 'move' | 'spray' | 'prop';
const SLOTS: [Slot, string, string][] = [
  ['cape', 'Peleryna', 'fa-flag'], ['wings', 'Skrzydła', 'fa-dove'], ['elytra', 'Elytra', 'fa-feather'],
  ['trail', 'Ślad', 'fa-shoe-prints'], ['aura', 'Aura', 'fa-wand-sparkles'], ['pet', 'Pupil', 'fa-paw'],
  ['hat', 'Na głowę', 'fa-hat-cowboy'], ['top', 'Ubranie', 'fa-shirt'], ['kill', 'Efekt zabójstwa', 'fa-skull-crossbones'],
  ['suit', 'Strój', 'fa-user-astronaut'],
  ['shield', 'Tarcza', 'fa-shield'], ['weapon', 'Skórka broni', 'fa-crosshairs'],
  ['shoes', 'Buty', 'fa-socks'], ['hands', 'Dłonie', 'fa-mitten'],
  ['face', 'Twarz', 'fa-glasses'], ['ears', 'Uszy i rogi', 'fa-cat'],
  ['back', 'Na plecy', 'fa-person-hiking'], ['tail', 'Ogon', 'fa-cat'],
  ['ring', 'Krąg pod stopami', 'fa-circle-dot'], ['move', 'Efekt ruchu', 'fa-person-running'],
  ['spray', 'Spray', 'fa-spray-can'],
  ['prop', 'Rekwizyt', 'fa-dolly'],
];
/** Without the server (or before 0.8) only the first eight capes are known. */
const SLASH_CAPES: [string, string][] = [
  ['slash', 'SlashClient'], ['ocean', 'Ocean'], ['ember', 'Ember'], ['forest', 'Forest'],
  ['galaxy', 'Galaxy'], ['rose', 'Rose'], ['gold', 'Gold'], ['mono', 'Mono'],
];
/** Particles and pets are the game's own: in the launcher they get an icon. */
const ITEM_ICONS: Record<string, string> = {
  hearts: 'fa-heart', sparks: 'fa-bolt', snow: 'fa-snowflake', notes: 'fa-music', flames: 'fa-fire',
  enchant: 'fa-book-open', portal: 'fa-circle-notch', cherry: 'fa-spa', souls: 'fa-ghost', royal: 'fa-crown',
  allay: 'fa-feather-pointed', vex: 'fa-skull', bat: 'fa-moon', parrot: 'fa-crow', bee: 'fa-bug',
  clouds: 'fa-cloud', stars: 'fa-star', bubbles: 'fa-circle', emerald: 'fa-gem', soulfire: 'fa-fire-flame-curved',
  glow: 'fa-lightbulb', magic: 'fa-hat-wizard', amber: 'fa-droplet', sculk: 'fa-ghost',
  blaze: 'fa-fire', phantom: 'fa-dragon',
  crits: 'fa-burst', witch: 'fa-flask', ink: 'fa-droplet', ash: 'fa-smog',
  spores: 'fa-seedling', nautilus: 'fa-water', tears: 'fa-face-sad-tear', fireflies: 'fa-lightbulb',
  leaves_gold: 'fa-leaf', leaves_autumn: 'fa-leaf',
  infernal: 'fa-fire-flame-simple', frostaura: 'fa-snowflake', feathers: 'fa-feather', leaves_fall: 'fa-leaf',
  axolotl: 'fa-fish', frog: 'fa-frog', fox: 'fa-paw', cat: 'fa-cat',
  // kill effects
  lightning: 'fa-bolt-lightning', blood: 'fa-droplet', heartburst: 'fa-heart-crack', firework: 'fa-wand-magic-sparkles',
  soulrise: 'fa-fire-flame-curved', enderpoof: 'fa-eye', confetti: 'fa-champagne-glasses', blast: 'fa-explosion',
  shatter: 'fa-icicles', coins: 'fa-coins', ghost: 'fa-ghost', flamering: 'fa-ring',
  // movement effects (ringMovePreview.ts has their colours)
  move_steps: 'fa-shoe-prints', move_jump: 'fa-cloud', move_landing: 'fa-burst', move_arrows: 'fa-location-arrow',
  move_sprint: 'fa-bolt', move_bubbles: 'fa-circle-dot', move_petals: 'fa-spa',
};
/** The kill effects' icons in their own colours (the other icons are the accent's). */
const KILL_ICON_COLORS: Record<string, string> = {
  lightning: '#bfe6ff', blood: '#d32f2f', heartburst: '#ff5c7a', firework: '#ffd93b', soulrise: '#5fe3f0', enderpoof: '#c070ff',
  confetti: '#ff7ad9', blast: '#ffa21f', shatter: '#9fd8ff', coins: '#ffd23f', ghost: '#f4f6ff', flamering: '#ff6a1f',
};
const RANK_NAMES: Record<string, string> = { admin: 'Admin', support: 'Support', partner: 'Partner', friend: 'Przyjaciel', friend_pink: 'Przyjaciel' };
let cosmeticSlot: Slot = 'cape';
/** The sets' tab is open instead of a slot's (servers from 0.9.70 send sets). */
let cosmeticSets = false;
/** The Minecraft account (uuid without dashes) shown in the Accounts tab: it may have a set of its own. */
let cosmeticCharacter = '';

/** The back of a wing (64×32 elytra layout, HD 4×), twice, mirrored: a pair of wings. */
function wingsThumbnail(texture: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 24;
  canvas.height = 20;
  const img = new Image();
  img.onload = () => {
    const s = img.naturalWidth / 64;
    canvas.width = 24 * s;
    canvas.height = 20 * s;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 34 * s, 2 * s, 12 * s, 20 * s, 12 * s, 0, 12 * s, 20 * s);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 34 * s, 2 * s, 12 * s, 20 * s, -12 * s, 0, 12 * s, 20 * s);
  };
  img.src = texture;
  return canvas;
}

/** A shield's face, cut from its picture (the game's shield layout at 4×). */
function heldShieldThumbnail(texture: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  // tall like the shield itself (12×22 pixels), not the square tiles' wide picture size
  canvas.className = 'shield-icon';
  canvas.width = 48;
  canvas.height = 88;
  const img = new Image();
  img.onload = () => {
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 4, 4, 48, 88, 0, 0, 48, 88);
  };
  img.src = texture;
  return canvas;
}

/** The game's own pictures (spawn eggs, particles), from a downloaded game; {} until one is. */
let gamePictures: Record<string, string> | undefined;
async function loadGamePictures(): Promise<Record<string, string>> {
  if (gamePictures && Object.keys(gamePictures).length) return gamePictures;
  const found: Record<string, string> = (await api.cosmeticTextures().catch(() => null)) ?? {};
  gamePictures = found;
  return found;
}
let cosmeticPreview: CosmeticPreview | undefined;
/** The figure was set walking for the tail's tab (and stands again after it). */
let walkingForTail = false;


function cosmeticPicture(slot: Slot, id: string): Node {
  if (slot === 'cape') return animatedCapeThumbnail(id);
  if (slot === 'wings' || slot === 'elytra') return wingsThumbnail(`img/${slot}/${id}.png`);
  // clothing: a view of it from the front, a little from above (made with its pictures)
  if (slot === 'hat' || slot === 'top' || slot === 'shoes' || slot === 'hands' || slot === 'face' || slot === 'ears') return el('img', { className: 'clothing-icon', src: `img/clothing/icon/${id}.png`, alt: '' });
  if (slot === 'suit') return el('img', { className: 'clothing-icon', src: `img/suits/icon/${id}.png`, alt: '' });
  // back items and tails: a view from behind (made with their pictures)
  if (slot === 'back' || slot === 'tail') return el('img', { className: 'clothing-icon', src: `img/gear/icon/${id}.png`, alt: '' });
  // our own pets (not the game's mobs) have a picture of their own
  if (slot === 'pet' && OUR_PET_MODELS[id]) return el('img', { className: 'clothing-icon', src: `img/pets/icon/${id}.png`, alt: '' });
  // shields: the face of the shield (12×22 at 1,1 of the game's 64×64 layout, ours are 4×); weapons: their own picture
  if (slot === 'shield') return heldShieldThumbnail(`img/held/${id}.png`);
  if (slot === 'weapon') return el('img', { className: 'clothing-icon', src: `img/held/${id}.png`, alt: '' });
  // a spray is its picture
  if (slot === 'spray') return el('img', { className: 'clothing-icon', src: `img/spray/${id}.png`, alt: '' });
  // props: a view of it from its side
  if (slot === 'prop') return el('img', { className: 'clothing-icon', src: `img/props/icon/${id}.png`, alt: '' });
  if (slot === 'kill') {
    const i = el('i', { className: `fa-solid ${ITEM_ICONS[id] ?? 'fa-skull-crossbones'} cosmetic-icon` });
    i.style.color = KILL_ICON_COLORS[id] ?? '';
    return i;
  }
  // a ring is our own picture; a movement effect gets its icon in its colour
  if (slot === 'ring') return ringThumbnail('img/rings/', id);
  if (slot === 'move') {
    const i = el('i', { className: `fa-solid ${ITEM_ICONS[id] ?? 'fa-person-running'} cosmetic-icon` });
    i.style.color = MOVE_ICONS[id]?.[1] ?? '';
    return i;
  }
  // (the leaf auras are pictures of ours: also without a game)
  const icon = cosmeticIcon(gamePictures ?? {}, id);
  if (icon) return gameIcon(icon.srcs, icon.tint);
  return el('i', { className: `fa-solid ${ITEM_ICONS[id] ?? 'fa-star'} cosmetic-icon` });
}

type CosmeticsMe = { cape?: string; loadout?: Partial<Record<Slot, string>>; minecraft?: { uuid: string; name: string; loadout: Partial<Record<Slot, string>> | null }[] };
type CatalogItem = { id: string; slot: Slot; name: string; rank?: string; rankColor?: string; exclusive: boolean; available: boolean; frames?: number; price?: number; owned?: boolean; hint?: string; hintEn?: string; supporter?: number };
/** What the cosmetics were last drawn from: picking another slot's tab draws from it at once, without asking the server. */
let cosmeticsKept: { me?: CosmeticsMe; catalog: CatalogItem[]; walletBalance?: number; sets?: CosmeticSet[] } | undefined;
/** The read under way, so a redraw that needs no new data waits for it instead of asking again. */
let cosmeticsReading: Promise<NonNullable<typeof cosmeticsKept>> | undefined;
function readCosmeticsKept() {
  const reading = readCosmetics().then((data) => (cosmeticsKept = data));
  cosmeticsReading = reading;
  void reading.catch(() => undefined).finally(() => {
    if (cosmeticsReading === reading) cosmeticsReading = undefined;
  });
  return reading;
}
/**
 * Something was put on: the server's answer is the whole account with what is worn now, so the menu is
 * drawn from it without asking /v1/me and /v1/cosmetics again (what is offered did not change).
 */
function renderWorn(res: unknown) {
  const me = res as (CosmeticsMe & { id?: unknown }) | undefined;
  if (cosmeticsKept && !cosmeticsReading && me && typeof me === 'object' && typeof me.id === 'string') {
    cosmeticsKept = { ...cosmeticsKept, me };
    return renderSlashCapes(false);
  }
  return renderSlashCapes();
}

/** The cosmetics menu; `fresh` asks the server for what is worn and offered (a slot's tab picked uses what was just read). */
async function renderSlashCapes(fresh = true) {
  const pictures = await loadGamePictures();
  // not fresh: what is being read right now, or what was read last
  const data = fresh ? await readCosmeticsKept() : (cosmeticsReading ? await cosmeticsReading : cosmeticsKept) ?? await readCosmeticsKept();
  const { me, catalog, walletBalance } = data;
  // the sets with a part this launcher knows (older servers send none: no tab)
  const sets = (data.sets ?? []).filter((s) => Object.entries(s.parts).some(([slot, id]) => catalog.some((c) => c.id === id && c.slot === slot)));
  if (!sets.length) cosmeticSets = false;
  // a Minecraft account linked to the SlashClient account has a set of its own; others wear the account's
  const character = me?.minecraft?.find((m) => m.uuid === cosmeticCharacter);
  const worn: Partial<Record<Slot, string>> = character?.loadout ? { ...character.loadout } : { ...me?.loadout, cape: me?.cape ?? '' };
  $('#cosmetic-owner').textContent = character ? t('Zestaw postaci {0}', character.name) + (character.loadout ? '' : t(' (jak całe konto)')) : me ? t('Zestaw całego konta') : '';
  $('#cosmetic-shared').classList.toggle('hidden', !character?.loadout);
  const signedIn = !!me;
  if (walletBalance !== undefined) achievements.setBalance(walletBalance);
  // the balance and the way to the shop (the Shop view), while signed in to a server that has it
  $('#cosmetic-shop').classList.toggle('hidden', walletBalance === undefined);
  $('#cosmetic-sparks').textContent = (walletBalance ?? 0).toLocaleString(locale());
  $('#cosmetic-shop').title = t('Twoje {0}: {1}', currencyName(), sparks(walletBalance ?? 0));
  for (const c of catalog) if (c.frames) capeFrames.set(c.id, c.frames);
  const slots = SLOTS.filter(([slot]) => catalog.some((c) => c.slot === slot));
  if (!slots.some(([slot]) => slot === cosmeticSlot)) cosmeticSlot = 'cape';
  $('#slot-tabs').replaceChildren(...slots.map(([slot, name, icon]) => {
    const b = el('button', { type: 'button', className: `slot-tab${slot === cosmeticSlot && !cosmeticSets ? ' active' : ''}${worn[slot] ? ' worn' : ''}`, title: t(name) },
      el('i', { className: `fa-solid ${icon}` }), ` ${t(name)}`);
    b.addEventListener('click', () => {
      cosmeticSlot = slot;
      cosmeticSets = false;
      renderSlashCapes(false);
    });
    return b;
  }));
  if (sets.length) {
    // the sets after the slots: items of several slots that go together
    const b = el('button', { type: 'button', className: `slot-tab set-tab${cosmeticSets ? ' active' : ''}`, title: t('Zestawy') }, el('i', { className: 'fa-solid fa-layer-group' }), ` ${t('Zestawy')}`);
    b.addEventListener('click', () => {
      cosmeticSets = true;
      renderSlashCapes(false);
    });
    $('#slot-tabs').append(b);
  }
  $('#slot-tabs').classList.toggle('hidden', slots.length < 2);
  // the tabs scroll after a few rows (style.css): the picked one stays in view
  const activeTab = $('#slot-tabs').querySelector<HTMLElement>('.slot-tab.active');
  if (activeTab) $('#slot-tabs').scrollTop = Math.max(0, Math.min($('#slot-tabs').scrollTop, activeTab.offsetTop - $('#slot-tabs').offsetTop),
    activeTab.offsetTop - $('#slot-tabs').offsetTop + activeTab.offsetHeight - $('#slot-tabs').clientHeight);
  $('#slash-cape-note').textContent = !signedIn
    ? t('Zaloguj się w zakładce Znajomi (konto SlashClient), żeby nosić pelerynę SlashClient.')
    : cosmeticSets ? t('Przedmioty, które do siebie pasują. „Załóż zestaw” zakłada naraz wszystkie części, które masz; pod spodem widać, jak zdobyć resztę.')
    : cosmeticSlot === 'cape' ? t('Widzą ją inni gracze z SlashClient, na każdym serwerze. Zastępuje pelerynę Minecraft.')
    : cosmeticSlot === 'wings' ? t('Skrzydła zastępują pelerynę na plecach; z prawdziwą elytrą widać elytrę.')
    : cosmeticSlot === 'elytra' ? t('Wygląd elytry, gdy ją założysz (bez tego elytra ma wzór peleryny).')
    : cosmeticSlot === 'trail' ? t('Cząsteczki za Tobą, kiedy chodzisz.')
    : cosmeticSlot === 'aura' ? t('Cząsteczki wokół Ciebie, kiedy stoisz.')
    : cosmeticSlot === 'hat' ? t('Coś na głowę. Chowa się pod prawdziwym hełmem.')
    : cosmeticSlot === 'top' ? t('Ubranie na skinie. Chowa się pod prawdziwym napierśnikiem.')
    : cosmeticSlot === 'suit' ? t('Strój na całe ciało. Chowa czapkę i ubranie, a prawdziwa zbroja chowa część, którą zakrywa.')
    : cosmeticSlot === 'shoes' ? t('Buty na obu stopach. Chowają się pod prawdziwymi butami.')
    : cosmeticSlot === 'hands' ? t('Coś na dłonie lub nadgarstek, widać to też w pierwszej osobie.')
    : cosmeticSlot === 'face' ? t('Okulary, maska albo wąsy. Okulary zostają pod hełmem, maski i gogle się chowają.')
    : cosmeticSlot === 'ears' ? t('Uszy albo rogi na głowie; uszy co chwilę drgają. Chowają się pod hełmem i tam, gdzie przeszłyby przez czapkę.')
    : cosmeticSlot === 'kill' ? t('Krótki pokaz cząsteczek tam, gdzie pada pokonany przez Ciebie mob lub gracz. Widzą go gracze z SlashClient.')
    : cosmeticSlot === 'shield' ? t('Wygląd tarczy w Twojej ręce (ekwipunek i działanie bez zmian). Inni gracze widzą go tylko, jeśli włączą skórki innych graczy w ustawieniach gry – domyślnie nie, dla uczciwego PvP.')
    : cosmeticSlot === 'weapon' ? t('Wygląd wszystkich mieczy (skórki mieczy) albo łuku (skórki łuków) w Twojej ręce; ekwipunek, nazwa i działanie bez zmian. Inni gracze widzą go tylko, jeśli włączą skórki innych graczy w ustawieniach gry – domyślnie nie, dla uczciwego PvP.')
    : cosmeticSlot === 'back' ? t('Coś na plecy. Zajmuje miejsce peleryny i skrzydeł (nie widać ich wtedy) i chowa się pod prawdziwą elytrą.')
    : cosmeticSlot === 'tail' ? t('Ogon kołysze się, kiedy chodzisz. Pod peleryną zwisa niżej.')
    : cosmeticSlot === 'ring' ? t('Świecący krąg na ziemi pod Twoimi stopami, powoli się obraca. Widzą go gracze z SlashClient.')
    : cosmeticSlot === 'move' ? t('Cząsteczki, gdy chodzisz, skaczesz, lądujesz, biegasz, pływasz lub strzelasz. Widzą je gracze z SlashClient.')
    : cosmeticSlot === 'spray' ? t('Obrazek, który klawiszem malujesz na bloku przed sobą (w grze: Klawisze SlashClient). Znika po minucie; widzą go gracze z SlashClient na tym samym serwerze.')
    : cosmeticSlot === 'prop' ? t('Pchasz go przed sobą, gdy masz wolne ręce. Z przedmiotem w ręce, przy jedzeniu, pływaniu czy lataniu się chowa.')
    : t('Mały towarzysz lata przy Twoim ramieniu.');
  if (signedIn && !cosmeticSets && worn.back && (cosmeticSlot === 'cape' || cosmeticSlot === 'wings')) $('#slash-cape-note').textContent += t(' Nosisz coś na plecach: w grze widać to zamiast peleryny i skrzydeł.');
  const current = worn[cosmeticSlot] ?? '';
  const tile = (item: CatalogItem | undefined, content: Node) => {
    const id = item?.id ?? '';
    const title = item ? item.name : t('Nic');
    const locked = !!item && !item.available;
    // sold in the shop for sparks: the price on it, a click asks to buy (sparkShop.ts)
    const forSale = locked && !!item?.price && !item.owned;
    const why = forSale ? t('{0}: w sklepie za {1}', title, sparks(item!.price!))
      : item?.rank ? t('{0}: tylko dla rangi {1}', title, RANK_NAMES[item.rank] ?? item.rank)
      : item?.supporter ? t('{0}: dla wspierających projekt (Ustawienia → O programie → Wesprzyj projekt)', title)
      : item?.hint ? `${title}: ${getLang() === 'en' ? item.hintEn ?? item.hint : item.hint}`
      : t('{0}: ekskluzywna, przyznaje ją admin', title);
    const b = el('button', { type: 'button', className: `cape-choice${cosmeticSlot === 'cape' ? '' : ' square'}${id === current ? ' selected active' : ''}${id ? '' : ' none'}${forSale ? ' for-sale' : ''}`, title: locked ? why : title }, content);
    if (forSale) b.append(el('span', { className: 'cape-price' }, el('span', { className: 'spark-sign', textContent: '✦' }), ` ${item!.price!.toLocaleString(locale())}`));
    if (locked) b.append(el('i', { className: 'fa-solid fa-lock cape-lock' }));
    else if (item?.rank) {
      // in the rank's colour from the admin panel; an older server sends none, then the stylesheet's colour per rank
      const mark = el('i', { className: `fa-solid fa-shield-halved cape-lock rank-${item.rank}` });
      if (item.rankColor) mark.style.color = safeColor(item.rankColor);
      b.append(mark);
    }
    b.disabled = !signedIn || (locked && !forSale);
    b.addEventListener('click', async () => {
      if (forSale) {
        if ((await buyWithConfirm(item!, walletBalance ?? achievements.balance(), { api, toast, errorText }, cosmeticPicture(item!.slot, item!.id))) !== undefined) renderSlashCapes();
        return;
      }
      const slot = cosmeticSlot;
      const change = slot === 'cape' ? { cape: id } : { loadout: { [slot]: id } };
      const me = await guard(() => api.socialApi('POST', '/v1/me', character ? { character: character.uuid, ...change } : change));
      if (!me) return;
      if (slot === 'cape' && id) {
        await wearCape(id);
        $('#skin-back').classList.remove('hidden');
      }
      if (slot === 'elytra' && id) {
        stopCapeAnimation();
        await skinViewer?.loadCape(`img/elytra/${id}.png`, { backEquipment: 'elytra' });
        $('#skin-back').classList.remove('hidden');
      }
      toast(id ? t('{0} założone.', title) : t('Zdjęte.'));
      void renderWorn(me);
    });
    return b;
  };
  $('#slash-cape-grid').classList.toggle('set-list', cosmeticSets);
  if (cosmeticSets) {
    $('#slash-cape-grid').replaceChildren(...renderSets({
      sets, catalog, worn, signedIn,
      picture: (item) => cosmeticPicture(item.slot, item.id),
      sparks, rankName: (rank) => RANK_NAMES[rank] ?? rank,
      // every part we have, in one request; parts we lack stay as they are
      wear: async (set, body, owned, all) => {
        const res = await guard(() => api.socialApi('POST', '/v1/me', character ? { character: character.uuid, ...body } : body));
        if (!res) return;
        if (body.cape) await wearCape(body.cape);
        toast(t('Zestaw {0}: założone {1} z {2}.', getLang() === 'en' ? set.nameEn : set.name, owned, all));
        void renderWorn(res);
      },
      buy: async (item) => {
        if ((await buyWithConfirm(item, walletBalance ?? achievements.balance(), { api, toast, errorText }, cosmeticPicture(item.slot, item.id))) !== undefined) renderSlashCapes();
      },
      // under the mouse the figure tries the set on (what the preview draws itself: not the cape's picture)
      tryOn: (parts) => cosmeticPreview?.show({ ...worn, ...(parts ? Object.fromEntries(parts.map((p) => [p.slot, p.id])) : {}), kill: undefined, move: undefined, shield: undefined, weapon: undefined }),
    }));
  } else $('#slash-cape-grid').replaceChildren(
    tile(undefined, el('i', { className: 'fa-solid fa-ban' })),
    ...catalog.filter((c) => c.slot === cosmeticSlot).map((c) => tile(c, cosmeticPicture(c.slot, c.id))));
  // the preview wears what other players will see, and the note says which cape that is
  const capeId = worn.cape ?? '';
  const note = $('#skin-note');
  if (note.dataset.base !== undefined) {
    const name = catalog.find((c) => c.slot === 'cape' && c.id === capeId)?.name;
    note.textContent = note.dataset.base + (capeId ? t(' Peleryna: {0}.', !name || name === 'SlashClient' ? 'SlashClient' : `SlashClient · ${name}`) : note.dataset.cape ?? '');
  }
  if (!skinViewer) return;
  // the preview wears all of it: wings in the cape's place, the pet, trail and aura around
  cosmeticPreview ??= new CosmeticPreview(skinViewer, pictures);
  cosmeticPreview.pictures = pictures;
  // a back item takes the place of the cape and the wings (on their own tabs they show; on the elytra's, the elytra)
  const back = cosmeticSlot === 'cape' || cosmeticSlot === 'wings' || cosmeticSlot === 'elytra' ? undefined : worn.back;
  // the kill and movement effects play on the figure only while their tab is open (they would distract)
  const holding = cosmeticSlot === 'shield' || cosmeticSlot === 'weapon';
  // on its own tab the prop is seen from the side, the figure walking with it
  cosmeticPreview.show({ ...worn, back, kill: cosmeticSlot === 'kill' ? worn.kill : undefined, move: cosmeticSlot === 'move' ? worn.move : undefined,
    shield: holding ? worn.shield : undefined, weapon: holding ? worn.weapon : undefined, walk: cosmeticSlot === 'prop' });
  // the figure shows its back for a back item, its back and side for a tail, walking so the tail swings
  // (on the prop's tab the prop's own view turns it: propPreview.ts)
  if (cosmeticSlot !== 'prop') skinViewer.playerWrapper.rotation.y = cosmeticSlot === 'back' ? Math.PI : cosmeticSlot === 'tail' ? Math.PI * 0.7 : 0;
  const walking = skinViewer.animation instanceof WalkingAnimation;
  if (cosmeticSlot === 'tail' && !walking) {
    $('#skin-anim').click();
    walkingForTail = true;
  } else if (cosmeticSlot !== 'tail' && walkingForTail) {
    if (walking) $('#skin-anim').click();
    walkingForTail = false;
  }
  stopCapeAnimation();
  if (back) skinViewer.loadCape(null);
  else if (worn.wings) await skinViewer.loadCape(`img/wings/${worn.wings}.png`, { backEquipment: 'elytra' });
  else if (cosmeticSlot === 'elytra' && worn.elytra) await skinViewer.loadCape(`img/elytra/${worn.elytra}.png`, { backEquipment: 'elytra' });
  else if (capeId) await wearCape(capeId);
}

/** What is worn and what the server offers now (switched-off items left out, exclusive and rank ones saying if they are ours). */
async function readCosmetics(): Promise<NonNullable<typeof cosmeticsKept>> {
  // what is worn is read fresh: the launcher's copy of the account may predate the last change
  const state: { user?: unknown } | undefined = await api.socialState().catch(() => undefined);
  // both at once: the menu opens a round trip sooner
  const asked: Promise<CosmeticsMe | undefined> = state?.user ? api.socialApi('GET', '/v1/me').catch(() => undefined) : Promise.resolve(undefined);
  let walletBalance: number | undefined;
  let sets: CosmeticSet[] | undefined;
  const catalogAsked = api.socialApi('GET', '/v1/cosmetics').then((r: { capes: CatalogItem[]; items?: CatalogItem[]; wallet?: { balance: number }; sets?: CosmeticSet[] }) => {
    walletBalance = r.wallet?.balance;
    sets = Array.isArray(r.sets) ? r.sets : undefined;
    return r.items ?? r.capes.map((c) => ({ ...c, slot: 'cape' as Slot }));
  }).catch(() => undefined);
  const [me, offered] = await Promise.all([asked, catalogAsked]);
  const catalog: CatalogItem[] = offered ?? SLASH_CAPES.map(([id, name]) => ({ id, slot: 'cape' as Slot, name, exclusive: false, available: true }));
  return { me, catalog, walletBalance, sets };
}

$('#cosmetic-shop').addEventListener('click', () => openShop());
$('#cosmetic-shared').addEventListener('click', async () => {
  const res = cosmeticCharacter ? await guard(() => api.socialApi('POST', '/v1/me', { character: cosmeticCharacter, own: false })) : undefined;
  if (!res) return;
  toast(t('Ta postać nosi teraz zestaw całego konta.'));
  void renderWorn(res);
});

/** Which capes are shown: SlashClient's, or the Minecraft account's own (Microsoft accounts only). */
function showCapeTab(tab: 'slash' | 'mojang') {
  $('#slash-cape-row').classList.toggle('hidden', tab !== 'slash');
  $('#cape-row').classList.toggle('hidden', tab !== 'mojang');
  document.querySelectorAll<HTMLButtonElement>('#cape-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
}
document.querySelectorAll<HTMLButtonElement>('#cape-tabs button').forEach((b) => b.addEventListener('click', () => showCapeTab(b.dataset.tab as 'slash' | 'mojang')));

async function loadSkinEditor(account: { id: string; type: string; uuid?: string }) {
  cosmeticCharacter = (account.uuid ?? '').toLowerCase().replace(/-/g, '');
  renderSlashCapes();
  $('#skin-edit').classList.toggle('hidden', account.type !== 'msa');
  // an offline account has no Minecraft capes: only SlashClient's
  $('#cape-tabs').classList.toggle('hidden', account.type !== 'msa');
  if (account.type !== 'msa') showCapeTab('slash');
  $('#skin-pending').classList.add('hidden');
  $('#skin-actions').classList.remove('hidden');
  $('#cape-apply').classList.add('hidden');
  if (account.type !== 'msa') return;
  // an account seen before: its capes at once (then read again), placeholders only the first time
  const kept = capesKept.get(account.id);
  if (kept) showOwnedCapes(kept);
  else $('#cape-grid').replaceChildren(...skeletons('shot', 3).map((s) => Object.assign(s, { className: 'cape-choice sk' })));
  const owned: OwnedCape[] | undefined = await guard(() => api.ownedCapes(account.id));
  if (skinAccountId !== account.id) return;
  if (owned) capesKept.set(account.id, owned);
  if (kept && JSON.stringify(kept) === JSON.stringify(owned)) return;
  showOwnedCapes(owned ?? []);
}

/** The Minecraft capes of each account, as last read. */
const capesKept = new Map<string, OwnedCape[]>();

function showOwnedCapes(list: OwnedCape[]) {
  capes = list;
  chosenCape = capes.find((c) => c.active)?.id ?? '';
  // no Minecraft capes on this account: no tab to switch to
  $('#cape-tabs').classList.toggle('hidden', !capes.length);
  if (!capes.length) showCapeTab('slash');
  renderCapeGrid();
}

$('#cape-apply').addEventListener('click', () => {
  const accountId = skinAccountId;
  if (!accountId) return;
  const id = chosenCape || null;
  busy($<HTMLButtonElement>('#cape-apply'), async () => {
    try {
      await api.setCape(accountId, id);
      toast(id ? t('Ustawiono pelerynę.') : t('Peleryna ukryta.'));
      refreshSkinCaches(accountId);
      renderSkin();
    } catch (err) {
      toast(errorText(err), true);
    }
  });
});

/** A picked (or dropped) skin on the model of a Microsoft account, waiting for "Zapisz skin". */
async function showPendingSkin(preview: string) {
  if (!skinViewer) return;
  await skinViewer.loadSkin(preview, { model: skinVariant === 'slim' ? 'slim' : 'default' });
  skinViewer.playerObject.userData.pending = preview;
  $('#skin-actions').classList.add('hidden');
  $('#skin-pending').classList.remove('hidden');
  $('#skin-note').textContent = t('Podgląd nowego skina. Zapisz, żeby ustawić go w grze.');
}
$('#skin-change').addEventListener('click', async () => {
  const preview: string | undefined = await guard(() => api.pickSkinFile());
  if (preview) await showPendingSkin(preview);
});
document.querySelectorAll<HTMLButtonElement>('#skin-variant button').forEach((b) =>
  b.addEventListener('click', () => {
    skinVariant = b.dataset.variant as 'classic' | 'slim';
    document.querySelectorAll('#skin-variant button').forEach((x) => x.classList.toggle('active', x === b));
    const pending = skinViewer?.playerObject.userData.pending as string | undefined;
    if (pending) skinViewer!.loadSkin(pending, { model: skinVariant === 'slim' ? 'slim' : 'default' });
  }));
$('#skin-cancel').addEventListener('click', () => {
  const accountId = skinAccountId;
  if (accountId) refreshSkinCaches(accountId);
  renderSkin();
});
$('#skin-upload').addEventListener('click', () => {
  const accountId = skinAccountId;
  if (!accountId) return;
  busy($<HTMLButtonElement>('#skin-upload'), async () => {
    try {
      await api.uploadSkin(accountId, skinVariant);
      toast(t('Skin zmieniony. W grze i na serwerach zobaczysz go od następnego wejścia.'));
      refreshSkinCaches(accountId);
      renderSkin();
    } catch (err) {
      toast(errorText(err), true);
    }
  });
});
$('#skin-reset').addEventListener('click', async () => {
  const accountId = skinAccountId;
  if (!accountId || !(await ask(t('Przywrócić domyślny skin na koncie Minecraft?'), t('Przywróć'), { okIcon: 'fa-rotate-left' }))) return;
  busy($<HTMLButtonElement>('#skin-reset'), async () => {
    try {
      await api.resetSkin(accountId);
      toast(t('Przywrócono domyślny skin.'));
      refreshSkinCaches(accountId);
      renderSkin();
    } catch (err) {
      toast(errorText(err), true);
    }
  });
});

// ---------- the skin of an offline account for SlashClient players (server's offlineSkins) ----------

interface OfflineSkin { name: string; hash: string; slim: boolean }
/** The skin saved for the shown offline account's nick; undefined = none (or not read yet). */
let offlineCurrent: OfflineSkin | undefined;
let offlineVariant: 'classic' | 'slim' = 'classic';
/** A skin picked (file or library) and shown on the model, waiting for "Save skin". */
let offlinePending: string | undefined;
let offlineSignedIn = false;
/** Whether the section can save for the shown account: offline, signed in, a server that keeps such skins. */
const offlineSkinUsable = (account: { type: string } | undefined) => account?.type === 'offline' && offlineSkinsOffered() && offlineSignedIn;

/**
 * The section under an offline account's skin: only when the server has offlineSkins (an older
 * server or a switched-off feature: nothing, as before), with a sign-in button when signed out.
 */
async function renderOfflineSkin(account: { id: string; type: string; name: string }) {
  offlinePending = undefined;
  offlineCurrent = undefined;
  const box = $('#offline-skin');
  const shown = account.type === 'offline' && featuresKnown() && offlineSkinsOffered();
  box.classList.toggle('hidden', !shown);
  if (!shown) return;
  const state: { user?: unknown } | undefined = await api.socialState().catch(() => undefined);
  offlineSignedIn = !!state?.user;
  $('#offline-skin-login').classList.toggle('hidden', offlineSignedIn);
  $('#offline-skin-actions').classList.toggle('hidden', !offlineSignedIn);
  $('#offline-skin-model').classList.add('hidden');
  $('#offline-skin-remove').classList.add('hidden');
  $('#offline-skin-state').textContent = '';
  renderLibrary();
  if (!offlineSignedIn) return;
  const current: OfflineSkin | null | undefined = await api.offlineSkin(account.id).catch(() => undefined);
  if (skinAccountId !== account.id) return;
  offlineCurrent = current ?? undefined;
  offlineVariant = offlineCurrent?.slim ? 'slim' : 'classic';
  showOfflineSkinState();
}

function showOfflineSkinState() {
  document.querySelectorAll<HTMLButtonElement>('#offline-skin-variant button').forEach((x) => x.classList.toggle('active', x.dataset.variant === offlineVariant));
  $('#offline-skin-remove').classList.toggle('hidden', !offlineCurrent || !!offlinePending);
  $('#offline-skin-save').classList.toggle('hidden', !offlinePending);
  $('#offline-skin-cancel').classList.toggle('hidden', !offlinePending);
  // the arm model of a saved skin changes at once; with nothing saved or picked there is nothing to change
  $('#offline-skin-model').classList.toggle('hidden', !offlinePending && !offlineCurrent);
  $('#offline-skin-state').textContent = offlinePending ? t('Podgląd – jeszcze nie zapisany') : offlineCurrent ? t('Ustawiony') : t('Brak skina');
}

/** A picked skin on the model, waiting for "Save skin". */
async function previewOfflineSkin(preview: string, variant: 'classic' | 'slim') {
  if (!skinViewer) return;
  offlinePending = preview;
  offlineVariant = variant;
  await skinViewer.loadSkin(preview, { model: variant === 'slim' ? 'slim' : 'default' });
  skinViewer.playerObject.userData.pending = preview;  $('#skin-note').textContent = t('Podgląd nowego skina. Zapisz, żeby gracze SlashClient go zobaczyli.');
  showOfflineSkinState();
}

/** Saves for the shown offline account: the picked skin, or the saved one with another arm model. */
function saveOfflineSkin(button: HTMLButtonElement) {
  const accountId = skinAccountId;
  if (!accountId) return;
  return busy(button, async () => {
    try {
      offlineCurrent = await api.saveOfflineSkin(accountId, offlineVariant === 'slim');
      offlinePending = undefined;
      toast(t('Skin zapisany. Gracze z SlashClient zobaczą go na tym samym serwerze.'));
      refreshSkinCaches(accountId);
      renderSkin();
    } catch (err) {
      toast(errorText(err), true);
    }
  });
}

$('#offline-skin-signin').addEventListener('click', () => showView('friends'));

/**
 * A PNG dragged from the desktop onto the preview works like "Zmień skin…" (or "Wybierz plik PNG"
 * for an offline account): shown on the model with the arm model guessed, set after "Zapisz skin".
 */
{
  const stage = $('#skin-stage');
  let depth = 0;
  const overlay = (on: boolean) => $('#skin-drop').classList.toggle('hidden', !on);
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  stage.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    overlay(true);
  });
  stage.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
  });
  stage.addEventListener('dragleave', () => {
    if (--depth <= 0) (depth = 0), overlay(false);
  });
  stage.addEventListener('drop', async (e) => {
    e.preventDefault();
    depth = 0;
    overlay(false);
    const file = e.dataTransfer?.files[0];
    const account = store.accounts.find((a: { id: string }) => a.id === skinAccountId);
    if (!file || !account) return;
    if (account.type === 'offline' && !offlineSkinUsable(account)) {
      toast(offlineSkinsOffered() && !offlineSignedIn ? t('Zaloguj się do konta SlashClient, żeby ustawić skin.') : t('Na tym koncie nie da się teraz zmienić skina.'), true);
      return;
    }
    const picked: { preview: string; slim: boolean } | undefined = await guard(() => api.dropSkinFile(file));
    if (!picked || skinAccountId !== account.id) return;
    const variant = picked.slim ? 'slim' : 'classic';
    if (account.type === 'offline') {
      await previewOfflineSkin(picked.preview, variant);
      return;
    }
    skinVariant = variant;
    document.querySelectorAll<HTMLButtonElement>('#skin-variant button').forEach((x) => x.classList.toggle('active', x.dataset.variant === variant));
    await showPendingSkin(picked.preview);
  });
}
$('#offline-skin-file').addEventListener('click', async () => {
  const preview: string | undefined = await guard(() => api.pickSkinFile());
  if (preview) await previewOfflineSkin(preview, offlineVariant);
});
$('#offline-skin-lib').addEventListener('click', async () => {
  presets = (await guard(() => api.listSkinPresets())) ?? presets;
  if (!presets.length) {
    toast(t('Biblioteka skinów jest pusta. Dodaj do niej skiny poniżej albo wybierz plik PNG.'));
    return;
  }
  const grid = el('div', { className: 'lib-grid' }, ...presets.map((p) => {
    const b = el('button', { type: 'button', className: 'lib-choice', title: p.name }, skinFront(p.dataUrl, p.variant === 'slim'), el('span', { textContent: p.name }));
    b.addEventListener('click', async () => {
      close();
      const picked: { preview: string; variant: 'classic' | 'slim' } | undefined = await guard(() => api.offlineSkinFromPreset(p.id));
      if (picked) await previewOfflineSkin(picked.preview, picked.variant);
    });
    return b;
  }));
  const close = modalWindow(t('Z biblioteki skinów'), [grid], [], undefined, 'offline-skin-modal');
});
document.querySelectorAll<HTMLButtonElement>('#offline-skin-variant button').forEach((b) =>
  b.addEventListener('click', () => {
    const variant = b.dataset.variant as 'classic' | 'slim';
    if (variant === offlineVariant) return;
    offlineVariant = variant;
    showOfflineSkinState();
    if (offlinePending) void skinViewer?.loadSkin(offlinePending, { model: variant === 'slim' ? 'slim' : 'default' });
    else if (offlineCurrent) void saveOfflineSkin(b);
  }));
$('#offline-skin-save').addEventListener('click', () => void saveOfflineSkin($<HTMLButtonElement>('#offline-skin-save')));
$('#offline-skin-cancel').addEventListener('click', () => {
  const accountId = skinAccountId;
  if (accountId) refreshSkinCaches(accountId);
  renderSkin();
});
$('#offline-skin-remove').addEventListener('click', async () => {
  const accountId = skinAccountId;
  if (!accountId || !(await ask(t('Usunąć skin dla graczy SlashClient?'), t('Usuń'), { danger: true, okIcon: 'fa-trash' }))) return;
  busy($<HTMLButtonElement>('#offline-skin-remove'), async () => {
    try {
      await api.removeOfflineSkin(accountId);
      offlineCurrent = undefined;
      toast(t('Usunięto skin dla graczy SlashClient.'));
      refreshSkinCaches(accountId);
      renderSkin();
    } catch (err) {
      toast(errorText(err), true);
    }
  });
});
/** The feature switched on or off, or the player signed in or out: the section drawn again. */
function redrawOfflineSkin() {
  const account = store?.accounts?.find((a) => a.id === skinAccountId);
  if (account && !offlinePending) void renderOfflineSkin(account);
}
onFeatures(redrawOfflineSkin);
api.on('social:event', (e: { type?: string }) => {
  if (e?.type === 'state') redrawOfflineSkin();
});

// ---------- skin library ----------

interface SkinPreset { id: string; name: string; variant: 'classic' | 'slim'; capeId?: string | null; dataUrl: string }
let presets: SkinPreset[] = [];
/** The preset being previewed on the model; undefined = the account's own skin is shown. */
let chosenPreset: string | undefined;

/** Draws the front of a skin (head, body, arms, legs and their outer layers) into a 16×32 canvas. */
function skinFront(dataUrl: string, slim: boolean): HTMLCanvasElement {
  const canvas = el('canvas', { width: 16, height: 32 });
  const img = new Image();
  img.onload = () => {
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const legacy = img.naturalHeight === 32;
    const arm = slim ? 3 : 4;
    const part = (sx: number, sy: number, w: number, h: number, dx: number, dy: number) => ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h);
    // inner layer
    part(8, 8, 8, 8, 4, 0);
    part(20, 20, 8, 12, 4, 8);
    part(44, 20, arm, 12, 4 - arm, 8);
    part(legacy ? 44 : 36, legacy ? 20 : 52, arm, 12, 12, 8);
    part(4, 20, 4, 12, 4, 20);
    part(legacy ? 4 : 20, legacy ? 20 : 52, 4, 12, 8, 20);
    // outer layer
    part(40, 8, 8, 8, 4, 0);
    if (!legacy) {
      part(20, 36, 8, 12, 4, 8);
      part(44, 36, arm, 12, 4 - arm, 8);
      part(52, 52, arm, 12, 12, 8);
      part(4, 36, 4, 12, 4, 20);
      part(4, 52, 4, 12, 8, 20);
    }
  };
  img.src = dataUrl;
  return canvas;
}

async function loadLibrary() {
  presets = (await guard(() => api.listSkinPresets())) ?? presets;
  if (chosenPreset && !presets.some((p) => p.id === chosenPreset)) chosenPreset = undefined;
  renderLibrary();
}

/** Skins of the library already on screen: picking one or coming back does not make them appear again. */
const shownPresets = new Set<string>();

function renderLibrary() {
  $('#lib-empty').classList.toggle('hidden', presets.length > 0);
  $('#lib-grid').replaceChildren(...presets.map((p, i) => {
    const b = el('button', { type: 'button', className: `lib-choice${p.id === chosenPreset ? ' selected' : ''}`, title: p.name },
      skinFront(p.dataUrl, p.variant === 'slim'), el('span', { textContent: p.name }));
    b.style.animationDelay = `${Math.min(i, 12) * 25}ms`;
    if (shownPresets.has(p.id)) b.style.animation = 'none';
    shownPresets.add(p.id);
    b.addEventListener('click', () => (p.id === chosenPreset ? leavePreview() : previewPreset(p.id)));
    return b;
  }));
  const p = presets.find((x) => x.id === chosenPreset);
  $('#lib-detail').classList.toggle('hidden', !p);
  if (!p) return;
  const name = $<HTMLInputElement>('#lib-name');
  if (document.activeElement !== name) name.value = p.name;
  document.querySelectorAll<HTMLButtonElement>('#lib-variant button').forEach((x) => x.classList.toggle('active', x.dataset.variant === p.variant));
  const cape = capes.find((c) => c.id === p.capeId);
  $('#lib-cape').textContent = p.capeId === undefined ? '' : p.capeId === null ? t('Bez peleryny') : t('Peleryna: {0}', cape?.alias ?? t('z innego konta'));
  const account = store.accounts.find((a) => a.id === skinAccountId);
  const apply = $<HTMLButtonElement>('#lib-apply');
  // an offline account puts it on as its skin for SlashClient players
  apply.disabled = account?.type !== 'msa' && !offlineSkinUsable(account);
  apply.title = apply.disabled ? t('Skin i pelerynę można zmienić tylko na koncie Microsoft.') : '';
}

/** Shows a preset on the 3D model without changing anything on the account. */
async function previewPreset(id: string) {
  const p = presets.find((x) => x.id === id);
  if (!p || !skinViewer) return;
  forgetPendingSkin();
  chosenPreset = id;
  renderLibrary();
  await skinViewer.loadSkin(p.dataUrl, { model: p.variant === 'slim' ? 'slim' : 'default' });
  const cape = capes.find((c) => c.id === p.capeId);
  if (cape?.texture) {
    stopCapeAnimation();
    await skinViewer.loadCape(cape.texture);
  }
  else if (p.capeId === null) skinViewer.resetCape();
  $('#skin-note').textContent = t('Podgląd skina „{0}” z biblioteki.', p.name);
}

/** Back to the account's own skin. */
function leavePreview() {
  chosenPreset = undefined;
  renderLibrary();
  skinAccountId = undefined;
  renderSkin();
}

$('#lib-save').addEventListener('click', () => {
  const account = store.accounts.find((a) => a.id === skinAccountId);
  if (!account) return;
  // the cape it wears now goes with it; offline accounts and accounts without capes leave capes alone
  const capeId = account.type === 'msa' && capes.length ? capes.find((c) => c.active)?.id ?? null : undefined;
  busy($<HTMLButtonElement>('#lib-save'), async () => {
    try {
      const preset = await api.saveCurrentSkin(account.id, account.name, capeId);
      toast(t('Zapisano skin w bibliotece.'));
      chosenPreset = preset.id;
      await loadLibrary();
    } catch (err) {
      toast(errorText(err), true);
    }
  });
});
$('#lib-import').addEventListener('click', async () => {
  const added: { id: string }[] | undefined = await guard(() => api.importSkinPresets());
  if (!added?.length) return;
  toast(t('Dodano do biblioteki: {0}', added.length));
  await loadLibrary();
  previewPreset(added[added.length - 1].id);
});
$('#lib-name').addEventListener('change', async () => {
  const id = chosenPreset;
  if (!id) return;
  await guard(() => api.updateSkinPreset(id, { name: $<HTMLInputElement>('#lib-name').value }));
  await loadLibrary();
});
$('#lib-name').addEventListener('keydown', (e) => {
  if ((e as KeyboardEvent).key === 'Enter') $<HTMLInputElement>('#lib-name').blur();
});
document.querySelectorAll<HTMLButtonElement>('#lib-variant button').forEach((b) =>
  b.addEventListener('click', async () => {
    const id = chosenPreset;
    if (!id) return;
    await guard(() => api.updateSkinPreset(id, { variant: b.dataset.variant }));
    await loadLibrary();
    previewPreset(id);
  }));
$('#lib-remove').addEventListener('click', async () => {
  const p = presets.find((x) => x.id === chosenPreset);
  if (!p || !(await ask(t('Usunąć „{0}” z biblioteki?', p.name), t('Usuń'), { danger: true, okIcon: 'fa-trash' }))) return;
  await guard(() => api.removeSkinPreset(p.id));
  leavePreview();
  await loadLibrary();
});
$('#lib-apply').addEventListener('click', () => {
  const accountId = skinAccountId;
  const p = presets.find((x) => x.id === chosenPreset);
  if (!accountId || !p) return;
  const offline = store.accounts.find((a) => a.id === accountId)?.type === 'offline';
  busy($<HTMLButtonElement>('#lib-apply'), async () => {
    try {
      if (offline) {
        // an offline account wears it for SlashClient players on the same server
        await api.offlineSkinFromPreset(p.id);
        await api.saveOfflineSkin(accountId, p.variant === 'slim');
        toast(t('Skin zapisany. Gracze z SlashClient zobaczą go na tym samym serwerze.'));
      } else {
        await api.applySkinPreset(accountId, p.id);
        toast(t('Ustawiono skin „{0}”. W grze zobaczysz go od następnego wejścia.', p.name));
      }
      chosenPreset = undefined;
      refreshSkinCaches(accountId);
      renderSkin();
      renderLibrary();
    } catch (err) {
      // the library's skin was handed over as a picked one: not saved, it must not wait for the next change
      if (offline) forgetPendingSkin();
      toast(errorText(err), true);
    }
  });
});

$('#skin-anim').addEventListener('click', () => {
  if (!skinViewer) return;
  const walking = skinViewer.animation instanceof WalkingAnimation;
  skinViewer.animation = walking ? new IdleAnimation() : new WalkingAnimation();
  $('#skin-anim').replaceChildren(el('i', { className: walking ? 'fa-solid fa-person-walking' : 'fa-solid fa-person' }), t(walking ? ' Chodzenie' : ' Stój'));
});
$('#skin-editor').addEventListener('click', async () => {
  const account = store.accounts.find((a) => a.id === skinAccountId);
  if (!account) return;
  // edit what the model shows: a picked file, a library preset or the account's own skin
  const pending = skinViewer?.playerObject.userData.pending as string | undefined;
  const preset = presets.find((p) => p.id === chosenPreset);
  const source = pending ?? preset?.dataUrl ?? (await guard(() => api.getSkin(account.id)))?.dataUrl;
  if (!source) return;
  const slim = preset ? preset.variant === 'slim' : skinVariant === 'slim';
  await openSkinEditor({
    dataUrl: source,
    slim,
    name: preset?.name ?? account.name,
    canUse: account.type === 'msa',
    onSave: async (dataUrl, name, isSlim) => {
      try {
        await api.addSkinPreset(dataUrl, name, isSlim ? 'slim' : 'classic');
        toast(t('Zapisano skin w bibliotece.'));
        loadLibrary();
      } catch (err) {
        toast(errorText(err), true);
        throw err;
      }
    },
    onUse: async (dataUrl, isSlim) => {
      try {
        const preview: string = await api.setPendingSkin(dataUrl);
        skinVariant = isSlim ? 'slim' : 'classic';
        document.querySelectorAll<HTMLButtonElement>('#skin-variant button').forEach((x) => x.classList.toggle('active', x.dataset.variant === skinVariant));
        await skinViewer?.loadSkin(preview, { model: isSlim ? 'slim' : 'default' });
        if (skinViewer) skinViewer.playerObject.userData.pending = preview;
        $('#skin-actions').classList.add('hidden');
        $('#skin-pending').classList.remove('hidden');
        $('#skin-note').textContent = t('Podgląd nowego skina. Zapisz, żeby ustawić go w grze.');
      } catch (err) {
        toast(errorText(err), true);
        throw err;
      }
    },
  }).catch((err) => toast(errorText(err), true));
});
/** Zoom steps for the preview buttons (skinview3d's default is 0.9). */
function zoomSkin(step: number) {
  if (!skinViewer) return;
  skinViewer.zoom = Math.min(1.4, Math.max(0.5, Math.round((skinViewer.zoom + step) * 10) / 10));
}
$('#skin-zoom-in').addEventListener('click', () => zoomSkin(0.15));
$('#skin-zoom-out').addEventListener('click', () => zoomSkin(-0.15));
$('#skin-save').addEventListener('click', () => skinAccountId && guard(() => api.saveSkin(skinAccountId!)));
document.querySelector('.nav[data-view="accounts"]')?.addEventListener('click', () => {
  renderSkin();
  loadLibrary();
});

// ---------- fewer animations (Settings, or the system's own setting) ----------

const systemReduced = matchMedia('(prefers-reduced-motion: reduce)');
/** Whether animations are kept to a minimum: the player's choice, or the system asks for it. */
function motionReduced(): boolean {
  return !!store?.settings?.reduceMotion || systemReduced.matches;
}
/** Starts or stops what moves: the page's transitions (CSS), the sky, the skin preview's spin. */
function applyMotion() {
  document.documentElement.classList.toggle('reduce-motion', motionReduced());
  if (skinViewer) skinViewer.autoRotate = !motionReduced();
  refreshSplashLogo();
  wakeStars();
  season.apply();
}
systemReduced.addEventListener('change', applyMotion);
let wakeStars = () => {};
// the seasonal looks (season.ts): the player's setting, the admin's switch and fewer animations
const season = initSeason({
  settingOn: () => store?.settings?.seasonalLook !== false, featureOn: () => (featuresKnown() ? featureOn('seasonal') : undefined), reduced: motionReduced,
  setWindowIcon: (dataUrl) => api.setWindowIcon?.(dataUrl),
  plainLogo: () => plainLogo,
  splashLogo,
  logoTag: () => logoTag,
  setAllowed: (on) => api.setSeasonAllowed?.(on),
  picked: pickedSeason,
});
onFeatures(() => {
  season.apply();
  renderThemes();
});

// ---------- starfield (as on lista.slash3rss.dev) ----------

function startStars() {
  const canvas = $<HTMLCanvasElement>('#stars');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let still = motionReduced();
  let stars: { x: number; y: number; r: number; phase: number; speed: number }[] = [];

  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    canvas.style.width = `${innerWidth}px`;
    canvas.style.height = `${innerHeight}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round((innerWidth * innerHeight) / 9000);
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      r: Math.random() * 1.1 + 0.3,
      phase: Math.random() * Math.PI * 2,
      speed: 0.4 + Math.random() * 1.2,
    }));
  };

  const draw = (t: number) => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    // a warm sky in the Halloween season, white and red stars on Independence Day, white at Christmas, gold over New Year (season.ts)
    const cls = document.documentElement.classList;
    const tint = cls.contains('season-halloween') ? '253, 186, 116' : cls.contains('season-independence') ? '254, 202, 202'
      : cls.contains('season-christmas') ? '241, 245, 249' : cls.contains('season-newyear') ? '254, 240, 138' : currentTheme.stars;
    for (const s of stars) {
      const alpha = still ? 0.5 : 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(s.phase + (t / 1000) * s.speed));
      ctx.fillStyle = `rgba(${tint}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  // A slow twinkle needs few frames: 15 fps in front, 4 fps when another window has focus
  // (e.g. the game), none while minimised. A timer instead of requestAnimationFrame, so
  // the page is not woken up 60 times a second just to skip most frames.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    still = motionReduced();
    draw(performance.now());
    timer = document.hidden || still ? undefined : setTimeout(tick, document.hasFocus() ? 66 : 250);
  };
  // the setting changed: the sky starts twinkling again, or is drawn once, still
  wakeStars = () => {
    clearTimeout(timer);
    timer = undefined;
    tick();
  };
  const wake = () => {
    if (timer === undefined && !still) tick();
  };
  addEventListener('resize', () => {
    resize();
    draw(performance.now());
  });
  document.addEventListener('visibilitychange', wake);
  addEventListener('focus', () => {
    clearTimeout(timer);
    timer = undefined;
    wake();
  });
  resize();
  tick();
}

// ---------- task panel: install progress and completion ----------

interface TaskStart { id: string; title: string; icon?: string }
interface TaskProgress { id: string; stage: string; done: number; total: number; bytes?: number; totalBytes?: number; speed?: number }
interface TaskDone { id: string; ok: boolean; message: string; profileId?: string; missing?: number; action?: 'cloud' }

const taskCards = new Map<string, HTMLElement>();

api.on('task:start', ({ id, title, icon }: TaskStart) => startTaskCard(id, title, icon && isProjectIcon(icon) ? icon : 'logo.png'));
api.on('task:progress', (p: TaskProgress) => progressTaskCard(p));
api.on('task:done', (d: TaskDone) => finishTaskCard(d));

/** A progress card in the top right corner; `iconSrc` is a safe local or Modrinth picture. */
function startTaskCard(id: string, title: string, iconSrc: string) {
  const img = el('img', { alt: '' });
  img.src = iconSrc;
  const bar = el('div', { className: 'progress indeterminate' }, el('div'));
  const card = el('div', { className: 'task' }, img,
    el('div', { className: 'task-body' },
      el('div', { className: 'task-title', textContent: title, title }),
      el('div', { className: 'task-stage loading-text', textContent: t('Przygotowanie…') }),
      bar,
      el('div', { className: 'task-stats' })));
  taskCards.set(id, card);
  $('#tasks').prepend(card);
  trimStack();
}

function progressTaskCard({ id, stage, done, total, bytes, totalBytes, speed }: TaskProgress) {
  const card = taskCards.get(id);
  if (!card) return;
  const label = card.querySelector<HTMLElement>('.task-stage')!;
  const stats = card.querySelector<HTMLElement>('.task-stats')!;
  const bar = card.querySelector<HTMLElement>('.progress')!;
  const known = total > 1 || Boolean(totalBytes);
  const fraction = totalBytes ? Math.min(1, (bytes ?? 0) / totalBytes) : total ? done / total : 0;
  label.classList.toggle('loading-text', !known);
  label.textContent = known ? `${stage} · ${Math.round(fraction * 100)}%` : `${stage}…`;
  const parts: string[] = [];
  if (total > 1) parts.push(`${done}/${total}`);
  if (totalBytes) parts.push(`${fmtMb(bytes ?? 0)}/${fmtMb(totalBytes)} MB`);
  if (speed && done < total) parts.push(fmtSpeed(speed));
  stats.textContent = parts.join(' · ');
  bar.classList.toggle('indeterminate', !known);
  (bar.firstElementChild as HTMLElement).style.width = `${(fraction * 100).toFixed(1)}%`;
}

/** Turns a card into its result; `stayMs` overrides how long it stays. */
function finishTaskCard({ id, ok, message, profileId, missing, action }: TaskDone, stayMs?: number) {
  const card = taskCards.get(id);
  if (!card) return;
  taskCards.delete(id);
  card.classList.add(ok ? 'done' : 'failed');
  const body = card.querySelector('.task-body')!;
  const close = el('button', { type: 'button', textContent: t('Zamknij') });
  close.addEventListener('click', () => dismiss(card));
  const actions = el('div', { className: 'task-actions' });
  if (ok && profileId && missing) {
    // files still to download by hand: the way to them, not "Play now" (the game would not start)
    const get = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-download' }), t('Pobierz brakujące ({0})', missing));
    get.addEventListener('click', () => {
      dismiss(card);
      void openManual(profileId);
    });
    actions.append(close, get);
  } else if (ok && profileId) {
    const play = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-play' }), t('Graj teraz'));
    play.addEventListener('click', () => {
      dismiss(card);
      store.settings.selectedProfileId = profileId;
      renderPlay();
      startGame();
    });
    actions.append(close, play);
  } else if (!ok && profileId && action === 'cloud') {
    // the account's copy changed elsewhere: the way to the choice, not only "Close"
    const pick = el('button', { type: 'button', className: 'primary' }, el('i', { className: 'fa-solid fa-cloud' }), t('Wybierz wersję'));
    pick.addEventListener('click', () => {
      dismiss(card);
      void cloudCard.choose(profileId);
    });
    actions.append(close, pick);
  } else actions.append(close);
  body.replaceChildren(
    body.querySelector('.task-title')!,
    el('div', { className: 'task-result' }, el('i', { className: ok ? 'fa-solid fa-circle-check' : 'fa-solid fa-circle-xmark' }), el('span', { textContent: message })),
    actions);
  // everything goes away on its own; a modpack ("Play now") and errors stay longer to be read
  // a choice waiting for the player stays a minute
  dismissLater(card, stayMs ?? (action ? 60000 : !ok ? 15000 : profileId ? 20000 : 6000));
}

// ---------- updates ----------

/** The update channel's choice: shown when the server has a beta channel, or while on the beta (to come back). */
function showUpdateChannel() {
  const hidden = !betaUpdatesOffered() && store.settings.updateChannel !== 'beta';
  $('#update-channel-row').classList.toggle('hidden', hidden);
  // the channel is the only field here saved with "Zapisz"
  $('#update-channel-save').classList.toggle('hidden', hidden);
}
onFeatures(showUpdateChannel);

type UpdateStatus = { state: string; version?: string; percent?: number; manual?: boolean; reason?: string; error?: string; pausedUntil?: string; rollback?: string };
let updateClosed = '';
/** The bar at the top (a new version: downloading, ready, or to download on macOS) and the line in Settings. */
function showUpdate(u: UpdateStatus) {
  const bar = $('#update-bar');
  const text: Record<string, string> = {
    available: t('Dostępna nowa wersja SlashClient: {0}', u.version ?? ''),
    downloading: t('Pobieram nową wersję SlashClient {0}… {1}%', u.version ?? '', u.percent ?? 0),
    ready: t('Nowa wersja SlashClient jest gotowa: {0}', u.version ?? ''),
  };
  // macOS when it could not update itself: why, and the way out (moving to Applications, trying again)
  const outside = u.reason === 'translocated' || u.reason === 'disk-image';
  if (u.state === 'available' && u.manual) {
    text.available = outside
      ? t('Nowa wersja {0}. SlashClient działa spoza folderu Aplikacje, więc nie może zaktualizować się sam — przenieś go tam.', u.version ?? '')
      : u.reason === 'read-only'
        ? t('Nowa wersja {0}. SlashClient nie ma prawa zapisu w swoim folderze — pobierz nową wersję ręcznie.', u.version ?? '')
        : u.reason === 'failed'
          ? t('Nowa wersja {0}. Nie udało się jej zainstalować ({1}) — spróbuj ponownie albo pobierz ją ze strony.', u.version ?? '', u.error || t('nieznany błąd'))
          : text.available;
  }
  const key = `${u.state}:${u.version}`;
  bar.classList.toggle('hidden', !text[u.state] || updateClosed === key);
  $('#update-text').textContent = text[u.state] ?? '';
  $('#update-install').classList.toggle('hidden', u.state !== 'ready');
  const manual = u.state === 'available' && !!u.manual;
  $('#update-move').classList.toggle('hidden', !(manual && outside));
  $('#update-retry').classList.toggle('hidden', !(manual && u.reason === 'failed'));
  // the website's download: only when nothing else can help
  $('#update-download').classList.toggle('hidden', !(manual && !outside));
  // going back to an older version (Settings → "Wróć do poprzedniej wersji") says so
  if (u.rollback) {
    text.downloading = t('Pobieram SlashClient {0} (powrót do starszej wersji)… {1}%', u.version ?? '', u.percent ?? 0);
    text.ready = t('SlashClient {0} jest gotowy – uruchom ponownie, żeby wrócić do tej wersji.', u.version ?? '');
  }
  const settings: Record<string, string> = {
    dev: t('(wersja deweloperska, bez aktualizacji)'),
    checking: t('· sprawdzam…'),
    none: t('· najnowsza'),
    available: t('· dostępna {0}', u.version ?? ''),
    downloading: t('· pobieram {0} ({1}%)', u.version ?? '', u.percent ?? 0),
    ready: t('· {0} gotowa, uruchom ponownie', u.version ?? ''),
    error: t('· nie udało się sprawdzić'),
  };
  if (u.pausedUntil && (u.state === 'none' || u.state === 'idle')) settings[u.state] = t('· automatyczne aktualizacje wstrzymane');
  $('#update-state').textContent = settings[u.state] ?? '';
  $('#update-state').title = u.error ?? '';
}
api.on('update:status', showUpdate);
api.updateStatus().then(showUpdate);
$('#update-install').addEventListener('click', () => installUpdateNow());
$('#update-download').addEventListener('click', () => api.downloadUpdate());
$('#update-retry').addEventListener('click', () => api.retryUpdate());
$('#update-move').addEventListener('click', async () => {
  if (!(await api.moveToApplications())) toast(t('Nie udało się przenieść SlashClient do Aplikacji. Przeciągnij go tam w Finderze i uruchom ponownie.'), true);
});
$('#update-close').addEventListener('click', async () => {
  const u: UpdateStatus = await api.updateStatus();
  updateClosed = `${u.state}:${u.version}`;
  $('#update-bar').classList.add('hidden');
});
$('#update-check').addEventListener('click', async () => {
  const b = $<HTMLButtonElement>('#update-check');
  b.disabled = true;
  updateClosed = '';
  showUpdate(await api.checkForUpdates());
  b.disabled = false;
});

// switching the language takes effect immediately
$('#language-select').addEventListener('change', () => switchLanguage($<HTMLSelectElement>('#language-select').value));
async function switchLanguage(lang: string) {
  await api.saveSettings({ language: lang });
  applyLanguage(lang);
  render();
  renderProfiles();
  if (servers.length) renderServers();
  if (contentHits.length || installed.length) renderContent();
  // what was kept is drawn again in the new language (the news come in it)
  worldsShown = '';
  statsShown = '';
  if (document.querySelector('#view-profiles.active') && profilePane === 'worlds') renderWorlds();
  skinAccountId = undefined;
  if (document.querySelector('#view-accounts.active')) renderSkin();
  newsKept.clear();
  loadNews();
  launcherNews?.reload();
}

// ---------- SlashClient's own releases (launcherNews.ts) ----------

launcherNews = createLauncherNews({ api, toast, errorText, version: () => api.appVersion(), settings: () => store?.settings as never });
$('#launcher-news-history').addEventListener('click', () => launcherNews?.openHistory());
// the server has the changelog: back to the launcher's news if that was the tab last picked
launcherNews.onAvailable((on) => {
  if (on && newsTab === 'launcher' && !$('#news-wrap').classList.contains('hidden')) void setPlayTab('launcher');
});

// ---------- first-run wizard (wizard.ts) ----------

const wizard = createWizard({
  api, toast, errorText, avatar, switchLanguage,
  setReduceMotion: (on) => {
    store.settings.reduceMotion = on;
    applyMotion();
  },
  refreshFriends: () => friends.init(),
  play: async (profileId, start) => {
    store = await api.getStore();
    store.settings.selectedProfileId = profileId;
    render();
    showView('play');
    if (start) await startGame();
  },
});

// ---------- boot ----------

/** Hides the start-up screen and lets the interface slide in. */
/**
 * Linux: started from an AppImage that is not installed (Downloads, no menu entry): asked once whether to
 * install it into ~/Applications with an entry in the menu of applications; the button in Settings stays.
 */
async function offerLinuxInstall() {
  const state = await api.linuxInstallState().catch(() => undefined);
  $('#linux-install').classList.toggle('hidden', state !== 'not-installed');
  $('#linux-shortcut').classList.toggle('hidden', state !== 'installed');
  if (state !== 'not-installed' || store.settings.linuxInstallAsked) return;
  // not over the first-run wizard: once it is closed
  if (document.body.classList.contains('wz-open')) {
    const watch = new MutationObserver(() => {
      if (document.body.classList.contains('wz-open')) return;
      watch.disconnect();
      void offerLinuxInstall();
    });
    watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return;
  }
  const yes = await ask(t('Zainstalować SlashClient w Aplikacjach?'), t('Zainstaluj'), {
    detail: t('Launcher przeniesie się do folderu ~/Applications i pojawi się w menu aplikacji, z ikoną. Dalej będzie sam się aktualizował.'),
    okIcon: 'fa-download',
  });
  await api.saveSettings({ linuxInstallAsked: true }).catch(() => {});
  store.settings.linuxInstallAsked = true;
  if (yes) await installLinuxNow();
}

async function installLinuxNow() {
  try {
    // the launcher starts again from its new place
    if (!(await api.linuxInstall())) toast(t('Nie udało się zainstalować SlashClient.'), true);
  } catch (err) {
    toast(t('Nie udało się zainstalować SlashClient: {0}', errorText(err)), true);
  }
}
$('#linux-install').addEventListener('click', () => void installLinuxNow());
// a shortcut on the desktop: the Raspberry Pi's "Add to Desktop" makes a broken one for a user's own programs
$('#linux-shortcut').addEventListener('click', async () => {
  try {
    toast(await api.linuxDesktopShortcut() ? t('Skrót SlashClient jest na pulpicie.') : t('Nie udało się dodać skrótu na pulpit.'), false);
  } catch (err) {
    toast(t('Nie udało się dodać skrótu na pulpit: {0}', errorText(err)), true);
  }
});

function finishBoot() {
  $('#splash').classList.add('done');
  document.body.classList.remove('booting');
  document.body.classList.add('entering');
  setTimeout(() => {
    document.body.classList.remove('entering');
    $('#splash').remove();
  }, 900);
}

(async () => {
  const shownAt = performance.now();
  try {
    startStars();
    store = await api.getStore();
    currentTheme = applyTheme(store.settings.theme, store.settings.themeAccent);
    applyMotion();
    // the list of profiles could not be read at start: the profiles found on disk were added back
    // (or it is locked by another program, -1: nothing is saved until the launcher starts again)
    void api.recoveredProfiles().then((n: number) => n && toast(n < 0
      ? t('Inny program (np. antywirus) blokuje listę profili, więc zmiany z tego uruchomienia nie zostaną zapisane. Zamknij launcher i uruchom go ponownie.')
      : t('Nie udało się odczytać listy profili, więc odzyskano je z dysku ({0}). Sprawdź w ich ustawieniach wersję gry i loader.', n), true));
    // the launcher closed while it was replacing a profile's files: what became of them
    void api.putBackProfiles().then((list: { name: string; ok: boolean }[]) => {
      for (const { name, ok } of list ?? []) {
        toast(ok
          ? t('Launcher zamknął się w trakcie podmiany modów w profilu „{0}”. Poprzednie mody i konfiguracja wróciły z migawki.', name)
          : t('Launcher zamknął się w trakcie podmiany modów w profilu „{0}”, a migawki nie udało się przywrócić. Sprawdź mody w tym profilu.', name), !ok);
      }
    });
    void refreshOrphans();
    applyLanguage(store.settings.language);
    loadNews();
    render();
    friends.init();
  } finally {
    // keep the splash until fonts are ready and for at least a moment so it doesn't flicker,
    // but never wait on the network (and always hide it, even after an error)
    await document.fonts.ready;
    await new Promise((r) => setTimeout(r, Math.max(0, 700 - (performance.now() - shownAt))));
    finishBoot();
  }
  // a brand new installation: the first-run wizard
  wizard.maybeShow(store);
  void offerLinuxInstall();
  // started from the jump list: the profile clicked
  playFromJump(await api.jumpPending().catch(() => undefined));
  // started from a join link: its server
  joinFromLink(await api.linkPending().catch(() => undefined));
  // the launcher's releases; after an update "Co nowego w SlashClient X"
  void launcherNews?.init();
  versions =(await guard(() => api.listVersions())) ?? [];
  // a form already being edited is not filled again: only its list of versions
  renderVersionOptions($<HTMLSelectElement>('#version-select').value);
  loadBlockIcons();
  renderProfiles();
})();
