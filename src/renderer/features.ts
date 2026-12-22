import { getLang, t } from '../shared/i18n';
import { el } from './dialog';

/**
 * What the admin switched off for a while in the server's panel (Ustawienia → Funkcje) and the
 * announcement banner (Ustawienia → Komunikat), from GET /v1/features (server 0.9.23+; an older
 * server has none: everything is on, no banner). Asked on start, when the connection comes back,
 * when the server says it changed ({ type: 'features' }) and every 10 minutes.
 *
 * Switched-off parts are greyed out or left out where they are drawn (featureOn), and every
 * element with data-feature="<id>" gets the body class feature-off-<id> rules (style.css).
 */

export type FeatureId = 'shop' | 'support' | 'communities' | 'clans' | 'groups' | 'media' | 'cloud' | 'profiles' | 'sprays' | 'chatImages' | 'registration' | 'streams' | 'betaUpdates' | 'seasonal' | 'seasonalPick' | 'wiki' | 'offlineSkins';
export interface Banner { id: string; text: string; textEn: string; level: 'info' | 'warning'; link: string; start: number; end: number }
export interface FeatureState { features: Partial<Record<FeatureId, boolean>>; banner: Banner | null }

let state: FeatureState = { features: {}, banner: null };
/** Whether the server has answered once (before that every switch reads as on, though it may not be). */
let known = false;
export const featuresKnown = () => known;
const listeners: ((s: FeatureState) => void)[] = [];

/** Whether a feature is on (anything the server did not mention is on). */
export const featureOn = (id: FeatureId) => state.features[id] !== false;

/**
 * Whether an error says the server has no such part: an older one, or the admin switched it off. Anything
 * else (no connection, too many requests) says nothing about it, so what is on screen stays.
 */
export const featureMissing = (err: unknown) => /social:(?:not_found|http_404|feature_disabled)\b/.test(String((err as Error)?.message ?? err));

/** The server has a beta update channel and it is on (an older server says nothing of it: none). */
export const betaUpdatesOffered = () => state.features.betaUpdates === true;

/** The server keeps skins of offline accounts for SlashClient players (an older server says nothing of it: none). */
export const offlineSkinsOffered = () => state.features.offlineSkins === true;

/** Called whenever the switches or the banner change (the friends list draws its sections again). */
export function onFeatures(fn: (s: FeatureState) => void) {
  listeners.push(fn);
}

/** The text a part shows instead of itself while it is switched off. */
export const disabledText = () => t('Chwilowo wyłączone przez administratora.');

/** Only links the banner may carry: http(s) pages, or a path on the SlashClient site. */
export function bannerLink(link: string, socialUrl: string): string | undefined {
  if (/^https?:\/\/[^\s<>"']+$/i.test(link)) return link;
  const base = socialUrl.trim().replace(/\/+$/, '');
  if (/^\/(?!\/)[^\s<>"']*$/.test(link) && /^https?:\/\/[^\s/]+$/.test(base)) return base + link;
  return undefined;
}

/** A server's answer as the launcher keeps it (anything odd is left out). */
export function cleanFeatures(res: unknown): FeatureState {
  const r = (res && typeof res === 'object' ? res : {}) as { features?: unknown; banner?: unknown };
  const features: Partial<Record<FeatureId, boolean>> = {};
  if (r.features && typeof r.features === 'object') {
    for (const [k, v] of Object.entries(r.features as Record<string, unknown>)) if (typeof v === 'boolean') features[k as FeatureId] = v;
  }
  const b = r.banner as Partial<Banner> | null | undefined;
  const banner = b && typeof b === 'object' && typeof b.id === 'string' && (typeof b.text === 'string' || typeof b.textEn === 'string')
    ? { id: b.id, text: String(b.text ?? b.textEn ?? ''), textEn: String(b.textEn ?? b.text ?? ''), level: b.level === 'warning' ? 'warning' as const : 'info' as const,
      link: typeof b.link === 'string' ? b.link : '', start: Number(b.start) || 0, end: Number(b.end) || 0 }
    : null;
  return { features, banner };
}

interface FeatureDeps {
  api: { socialFeatures?: () => Promise<unknown>; on: (channel: string, fn: (e: any) => void) => void };
  socialUrl: () => string;
  /** Opens a link in the system browser. */
  openUrl: (url: string) => void;
}

const CLOSED = 'slashclient.bannerClosed';

export function initFeatures(deps: FeatureDeps) {
  const bar = el('div', { className: 'feature-banner hidden', id: 'feature-banner' });
  bar.setAttribute('role', 'status');
  const main = document.querySelector('main');
  main?.prepend(bar);
  /** The views move down by the banner's height while it shows. */
  const fit = () => {
    const shown = !bar.classList.contains('hidden');
    main?.classList.toggle('with-banner', shown);
    if (shown) main?.style.setProperty('--banner-h', `${bar.offsetHeight + 16}px`);
  };
  new ResizeObserver(fit).observe(bar);

  function drawBanner() {
    drawBannerContent();
    fit();
  }

  function drawBannerContent() {
    const b = state.banner;
    let closed = '';
    try {
      closed = localStorage.getItem(CLOSED) ?? '';
    } catch {
      // shown every time
    }
    // past its end while the launcher stayed open
    if (!b || closed === b.id || (b.end && Date.now() >= b.end)) {
      bar.classList.add('hidden');
      bar.replaceChildren();
      return;
    }
    bar.className = `feature-banner ${b.level}`;
    const text = getLang() === 'en' ? b.textEn || b.text : b.text;
    // the server's address may not be known yet when this is drawn: the link is made on the click
    const more = b.link && bannerLink(b.link, 'https://x') ? el('button', { type: 'button', className: 'link-button feature-banner-link', textContent: t('Więcej') }) : '';
    if (more) more.addEventListener('click', () => {
      const link = bannerLink(b.link, deps.socialUrl());
      if (link) deps.openUrl(link);
    });
    const close = el('button', { type: 'button', className: 'icon-btn feature-banner-close', title: t('Zamknij') }, el('i', { className: 'fa-solid fa-xmark' }));
    close.addEventListener('click', () => {
      try {
        localStorage.setItem(CLOSED, b.id);
      } catch {
        // nothing to remember it in
      }
      drawBanner();
    });
    bar.replaceChildren(el('i', { className: `fa-solid ${b.level === 'warning' ? 'fa-triangle-exclamation' : 'fa-circle-info'}` }), el('span', { className: 'feature-banner-text', textContent: text }), more, close);
  }

  function apply(next: FeatureState) {
    const changed = JSON.stringify(next) !== JSON.stringify(state) || !known;
    state = next;
    known = true;
    for (const id of ['shop', 'support', 'communities', 'clans', 'groups', 'media', 'cloud', 'profiles', 'sprays', 'chatImages', 'registration', 'seasonal'] as FeatureId[]) {
      document.body.classList.toggle(`feature-off-${id}`, !featureOn(id));
    }
    drawBanner();
    if (changed) for (const fn of listeners) fn(state);
  }

  /** When the server was last asked (a scheduled banner's start is not pushed, so it is asked now and then). */
  let askedAt = 0;
  async function refresh() {
    askedAt = Date.now();
    const res = await deps.api.socialFeatures?.().catch(() => undefined);
    // no answer (offline): keep what was known
    if (res !== undefined) apply(cleanFeatures(res));
  }

  // asked again once per connection, not on every status change
  let online = false;
  deps.api.on('social:event', (e: { type?: string; state?: { connected?: boolean }; features?: unknown; banner?: unknown }) => {
    if (e?.type === 'features') {
      // a newer server says what changed in the event itself; an older one only that something did
      if (e.features && typeof e.features === 'object') {
        const next = cleanFeatures(e);
        // the banner as it was, unless the event says it too
        apply('banner' in e ? next : { ...next, banner: state.banner });
      } else void refresh();
    } else if (e?.type === 'state') {
      const now = !!e.state?.connected;
      if (now && !online) void refresh();
      online = now;
    }
  });
  void refresh();
  // every 10 minutes while the window can be seen; hidden in the tray, once it is shown again
  const POLL_MS = 10 * 60_000;
  setInterval(() => {
    if (!document.hidden) void refresh();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - askedAt >= POLL_MS) void refresh();
  });
  return { refresh };
}
