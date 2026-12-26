// The site's pages switch without reloading: a click on a link to another page of the site (home,
// account, bug reports, shared logs, supporting the project, the terms and privacy policy, the changelog,
// the admin panel) fetches that page, puts its content in place of
// this one's and runs its script again; back and forward work the same way.
//
// A page's script may have left timers, animation loops and listeners on window or document behind:
// they belong to the page they were made on and stop when it is left.

import { restoreNav } from './navState.js';
import './toTop.js';

const PAGE = /^\/(|en|konto|account|admin|zgloszenia(\/\d+)?|bugs(\/\d+)?|logi\/[A-Za-z0-9]{10}|logs\/[A-Za-z0-9]{10}|rozmowa\/[\w-]{22}|wsparcie(\/(dziekujemy|anulowano|regulamin))?|support(\/(thanks|cancelled|terms))?|regulamin|terms|polityka-prywatnosci|privacy|zmiany|changelog)\/?$/;
const ROUTER = new URL(import.meta.url).pathname;

const native = {
  setTimeout: window.setTimeout.bind(window),
  setInterval: window.setInterval.bind(window),
  clearInterval: window.clearInterval.bind(window),
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  winAdd: window.addEventListener.bind(window),
  winRemove: window.removeEventListener.bind(window),
  docAdd: document.addEventListener.bind(document),
  docRemove: document.removeEventListener.bind(document),
};

/** Which page is shown: things made for an older one do nothing any more. */
let page = 0;
const intervals = new Set();
const listeners = [];

window.setTimeout = (fn, ms, ...args) => {
  const mine = page;
  return native.setTimeout((...a) => { if (mine === page && typeof fn === 'function') fn(...a); }, ms, ...args);
};
window.setInterval = (fn, ms, ...args) => {
  const id = native.setInterval(fn, ms, ...args);
  intervals.add(id);
  return id;
};
window.clearInterval = (id) => {
  intervals.delete(id);
  native.clearInterval(id);
};
window.requestAnimationFrame = (fn) => {
  const mine = page;
  return native.requestAnimationFrame((t) => { if (mine === page) fn(t); });
};
window.addEventListener = (type, fn, opts) => {
  listeners.push([native.winRemove, type, fn, opts]);
  native.winAdd(type, fn, opts);
};
document.addEventListener = (type, fn, opts) => {
  listeners.push([native.docRemove, type, fn, opts]);
  native.docAdd(type, fn, opts);
};

/** Stops what the page being left still had running; 'slashclient-leave' on window lets the page let go of the rest. */
function leave() {
  // what cannot just be dropped (3D figures with their WebGL context) is told first
  window.dispatchEvent(new Event('slashclient-leave'));
  page++;
  for (const id of intervals) native.clearInterval(id);
  intervals.clear();
  for (const [remove, type, fn, opts] of listeners.splice(0)) remove(type, fn, opts);
}

let asking = false;
/**
 * Asks the page before leaving it: one with unsaved text (the admin panel) puts a promise of yes or no in the
 * event's `detail.answer`. Its listener goes with the page like any other, see `leave`.
 */
async function mayLeave() {
  // the question is open already: one answer is enough, and until it comes the page stays
  if (asking) return false;
  const e = new CustomEvent('slashclient-leaving', { detail: {} });
  window.dispatchEvent(e);
  if (!e.detail.answer) return true;
  asking = true;
  try {
    return await e.detail.answer;
  } finally {
    asking = false;
  }
}

let loads = 0;

/**
 * Pages already fetched (or being fetched), by address: going back shows one at once, and a link the mouse
 * rests on or a finger touches is fetched before the click. Kept for a minute, so a page is not long out of date.
 */
const pages = new Map();
const KEEP_MS = 60_000;

function fetchPage(url) {
  const key = url.pathname + url.search;
  const had = pages.get(key);
  if (had && Date.now() - had.at < KEEP_MS) return had.html;
  const html = fetch(url.href, { headers: { Accept: 'text/html' } }).then((res) => {
    if (!res.ok || !res.headers.get('content-type')?.includes('text/html')) throw new Error(String(res.status));
    return res.text();
  });
  pages.set(key, { at: Date.now(), html });
  html.catch(() => pages.delete(key));
  return html;
}

/** Fetches a page ahead, with its look and its script (fetched, not run), so a click on it shows it quickly. */
function prefetch(url) {
  const key = url.pathname + url.search;
  if (pages.has(key) && Date.now() - pages.get(key).at < KEEP_MS) return;
  fetchPage(url).then((html) => {
    const next = new DOMParser().parseFromString(html, 'text/html');
    for (const link of next.querySelectorAll('link[rel="stylesheet"]')) {
      const href = new URL(link.getAttribute('href'), url).href;
      if (![...document.querySelectorAll('link[rel="stylesheet"], link[rel="preload"]')].some((l) => l.href === href)) {
        document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'style', href }));
      }
    }
    // the copy of its script the next page change will run (see below), fetched and parsed already
    for (const script of next.querySelectorAll('script[type="module"][src]')) {
      const src = new URL(script.getAttribute('src'), url);
      if (src.pathname === ROUTER) continue;
      src.searchParams.set('strona', String(loads + 1));
      if (![...document.querySelectorAll('link[rel="modulepreload"]')].some((l) => l.href === src.href)) {
        document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href: src.href }));
      }
    }
  }).catch(() => {});
}

/** A thin bar at the top while a page takes a moment, so a click is seen to do something. */
let bar;
function busy(on) {
  if (!on) {
    bar?.remove();
    bar = undefined;
    return;
  }
  bar ??= Object.assign(document.createElement('div'), { className: 'route-bar', ariaHidden: 'true' });
  bar.style.cssText = 'position:fixed;top:0;left:0;height:2px;width:30%;z-index:9999;pointer-events:none;'
    + 'background:linear-gradient(90deg,#3b82f6,#60a5fa);transition:width 2s ease-out;';
  document.documentElement.append(bar);
  requestAnimationFrame(() => { if (bar) bar.style.width = '85%'; });
}

/** The page change started last: a slower one started before it must not replace it when it finally loads. */
let navSeq = 0;

/** Shows another page of the site; `push` adds it to the history (not when going back or forward). */
export async function go(href, { push = true } = {}) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin || !PAGE.test(url.pathname)) {
    location.href = url.href;
    return;
  }
  if (!await mayLeave()) return;
  await load(url, push);
}

async function load(url, push) {
  const seq = ++navSeq;
  const slow = native.setTimeout(() => busy(true), 120);
  try {
    await show(url, push, seq);
  } finally {
    clearTimeout(slow);
    // the bar stays while a newer page change is still loading
    if (seq === navSeq) busy(false);
  }
}

async function show(url, push, seq) {
  let html;
  try {
    html = await fetchPage(url);
  } catch {
    if (seq === navSeq) location.href = url.href;
    return;
  }
  if (seq !== navSeq) return;
  const next = new DOMParser().parseFromString(html, 'text/html');
  // its look first (a stylesheet this page lacks), so it does not show unstyled
  await Promise.all([...next.querySelectorAll('link[rel="stylesheet"]')].map((link) => {
    const href = new URL(link.getAttribute('href'), url).href;
    if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href === href)) return undefined;
    const added = document.createElement('link');
    added.rel = 'stylesheet';
    added.href = href;
    document.head.append(added);
    return new Promise((done) => { added.onload = added.onerror = done; });
  }));
  if (seq !== navSeq) return;
  const swap = async () => {
    leave();
    // a question still open or fading out is gone with the page, and must not leave the next one unable to scroll
    document.documentElement.classList.remove('modal-open');
    if (push) history.pushState(null, '', url.href);
    here(url);
    document.title = next.title;
    // the home page is Polish at / and English at /en
    document.documentElement.lang = next.documentElement.lang || 'pl';
    // what the page says about itself (description, canonical address, link previews) goes with it
    const META = 'meta[name="description"], meta[name="robots"], meta[name="keywords"], link[rel="canonical"], meta[property^="og:"], meta[name^="twitter:"]';
    document.head.querySelectorAll(META).forEach((m) => m.remove());
    for (const m of next.head.querySelectorAll(META)) document.head.append(document.importNode(m, true));
    document.body.className = next.body.className;
    document.body.replaceChildren(...[...next.body.childNodes].map((n) => document.importNode(n, true)));
    // the signed-in player's name in the new header straight away, not "Zaloguj się" until its script asks
    restoreNav();
    // the look of the page left goes with it (the admin panel's and the site's do not mix)
    const wanted = new Set([...next.querySelectorAll('link[rel="stylesheet"]')].map((l) => new URL(l.getAttribute('href'), url).href));
    document.querySelectorAll('link[rel="stylesheet"]').forEach((l) => !wanted.has(l.href) && l.remove());
    // the page's script runs again for the new content (a fresh copy of it; the shared modules stay)
    loads++;
    let failed = false;
    for (const s of next.querySelectorAll('script[type="module"][src]')) {
      const src = new URL(s.getAttribute('src'), url);
      if (src.pathname === ROUTER) continue;
      src.searchParams.set('strona', String(loads));
      await import(src.href).catch((err) => (failed = true, console.error(err)));
    }
    // a page drawn whole by its script (the admin panel's empty #root) is shown once it has something in it;
    // not when its script did not load (a deploy restarting the server) and not forever: the page goes on as it is
    const root = document.getElementById('root');
    if (root && !root.children.length && !failed) {
      await new Promise((done) => {
        const seen = new MutationObserver(() => root.children.length && finish());
        const finish = () => (seen.disconnect(), done());
        native.setTimeout(finish, 10000);
        seen.observe(root, { childList: true });
      });
    }
    // a new page starts where it should at once (the site scrolls smoothly only within a page)
    if (url.hash) native.setTimeout(() => document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ behavior: 'instant' }), 50);
    else window.scrollTo({ top: 0, behavior: 'instant' });
  };
  // the page left stays on screen until the new one has drawn itself (the admin panel builds its whole look in
  // its script, after asking the server), then fades into it: no empty frame in another colour in between.
  // Not for long, though: the screen stands still meanwhile, so after a moment the page shows as far as it got.
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let swapped;
    await document.startViewTransition(() => {
      swapped = swap();
      return Promise.race([swapped, new Promise((done) => native.setTimeout(done, 250))]);
    }).finished.catch(() => {});
    await swapped;
  } else await swap();
}

/** A link to another page of the site the router shows, or null. */
function routed(target) {
  const a = target instanceof Element ? target.closest('a[href]') : null;
  if (!a || a.target || a.hasAttribute('download')) return null;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !PAGE.test(url.pathname)) return null;
  if (url.pathname === location.pathname && url.search === location.search) return null;
  return url;
}
// fetched ahead when the mouse rests on a link or a finger touches it (a click comes a moment later)
for (const type of ['mouseover', 'touchstart', 'focusin']) {
  native.docAdd(type, (e) => {
    const url = routed(e.target);
    if (url) prefetch(url);
  }, { passive: true });
}

native.docAdd('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
  if (!a || a.target || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || !PAGE.test(url.pathname)) return;
  // a place on this same page: the browser's own jump (and its hashchange)
  if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
  e.preventDefault();
  void go(url.href);
});

/** The page now shown (path and query): back or forward within one page only moves on it. */
let shown;
/** Its whole address, and its place in the browser's history (undefined in a browser that does not tell). */
let address;
let place;
function here(url) {
  shown = url.pathname + url.search;
  address = url.href;
  place = window.navigation?.currentEntry?.index;
}
here(location);
// a page changing its own address (the bug list's filters) is still the same page
const replace = history.replaceState.bind(history);
history.replaceState = (state, title, href) => {
  replace(state, title, href);
  here(location);
};
native.winAdd('popstate', async () => {
  if (location.pathname + location.search === shown) return here(location);
  const to = new URL(location.href);
  if (await mayLeave()) return void load(to, location.href !== to.href);
  // the browser has moved already: back to the page that stays (unless another press has done that meanwhile)
  if (location.pathname + location.search === shown) return;
  const now = window.navigation?.currentEntry?.index;
  if (place === undefined || now === undefined) history.pushState(null, '', address);
  else history.go(place - now);
});
