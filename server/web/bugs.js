// The bug tracker: the list (/zgloszenia), one report (/zgloszenia/<n>) and a new one (?nowe=1).
// A report is seen by its author and the team (older ones by everyone); the launcher's "Zgłoś błąd" comes here
// with what it knows about the game and the computer (?szkic=, kept on the server while the player signs in).
import { go } from '/router.js';
import { $, L, api, ago, avatarEl, confirmModal, el, english, errorText, fmtDate, guard, icon, localizePage, toast, token } from './common.js';
import { rankChip } from './ranks.js';

localizePage('SlashClient – Bug reports');
const STATUS = english() ? {
  open: ['Open', 'fa-regular fa-circle'],
  confirmed: ['Confirmed', 'fa-solid fa-circle-exclamation'],
  fixed: ['Fixed', 'fa-solid fa-circle-check'],
  closed: ['Closed', 'fa-solid fa-circle-xmark'],
  duplicate: ['Duplicate', 'fa-regular fa-clone'],
} : {
  open: ['Otwarte', 'fa-regular fa-circle'],
  confirmed: ['Potwierdzone', 'fa-solid fa-circle-exclamation'],
  fixed: ['Naprawione', 'fa-solid fa-circle-check'],
  closed: ['Zamknięte', 'fa-solid fa-circle-xmark'],
  duplicate: ['Duplikat', 'fa-regular fa-clone'],
};
const statusChip = (s) => el('span', { class: `chip st-${s}` }, icon(STATUS[s]?.[1] ?? 'fa-regular fa-circle'), STATUS[s]?.[0] ?? s);
const author = (handle) => (handle ? `@${handle}` : L('usunięte konto', 'deleted account'));
/** Who wrote it: the account, or the name on Discord of someone without one. */
const writer = (b) => (b.authorHandle ? author(b.authorHandle) : b.authorName || author(null));
/** The author's picture, or the first letter (someone known only from Discord, an older server). */
const face = (x) => avatarEl({ avatar: x.authorAvatar, handle: x.authorHandle || x.name });

let me;
const params = new URLSearchParams(location.search);
const bugId = Number(location.pathname.split('/')[2] ?? 0);
/** This page's place: gone from the document once the player is on another page of the site. */
const box = $('#bugs');
/** Replies and statuses show by themselves: asked again this often while the page is in sight, and at once when it comes back. */
const LIVE_MS = 5000;
function live(refresh) {
  // left for another page of the site while this one was loading: that one must not keep asking
  if (!box.isConnected) return;
  const ask = () => { if (!document.hidden) refresh().catch(() => undefined); };
  setInterval(ask, LIVE_MS);
  document.addEventListener('visibilitychange', ask);
}

function renderNav() {
  $('#nav-account .label').textContent = me ? me.name : L('Zaloguj się', 'Sign in');
  $('#nav-admin').classList.toggle('hidden', !me?.admin);
}

/** The account page brings the player back here after signing in (afterSignIn in account.js), with the launcher's log and all. */
const signInHint = (what) => el('div', { class: 'glass card row' }, icon('fa-solid fa-right-to-bracket'),
  el('span', { class: 'grow', textContent: L(`Żeby ${what}, zaloguj się. Potem wrócisz tutaj, nic nie przepadnie.`, `To ${what}, sign in. You will come back here afterwards, nothing gets lost.`) }),
  el('a', { class: 'btn primary', href: L('/konto', '/account'), onclick: () => {
    try {
      sessionStorage.setItem('slashclient.back', location.pathname + location.search);
    } catch {}
  } }, L('Zaloguj się', 'Sign in')));

// ---------- the computer and the game ----------

const DETAILS = [['launcher', 'Launcher', 'Launcher'], ['game', 'Minecraft', 'Minecraft'], ['loader', 'Loader', 'Loader'], ['java', 'Java', 'Java'], ['memory', 'Pamięć gry', 'Game memory'],
  ['os', 'System', 'System'], ['cpu', 'Procesor', 'Processor'], ['gpu', 'Karta graficzna', 'Graphics card'], ['ram', 'RAM', 'RAM'], ['screen', 'Ekran', 'Screen']];
/** What the launcher sent, as a list to open; '' when there is nothing. */
function detailsBox(details, open = false) {
  const rows = DETAILS.filter(([k]) => details?.[k]);
  if (!rows.length && !details?.mods?.length) return '';
  return el('details', { class: 'bug-details', open }, el('summary', {}, icon('fa-solid fa-microchip'), L(' Dane komputera i gry', ' Computer and game')),
    el('dl', {}, ...rows.flatMap(([k, pl, en]) => [el('dt', { textContent: L(pl, en) }), el('dd', { textContent: details[k] })])),
    details.mods?.length ? el('details', {}, el('summary', { textContent: L(`Mody (${details.mods.length})`, `Mods (${details.mods.length})`) }), el('p', { class: 'muted small', textContent: details.mods.join(', ') })) : '');
}

// ---------- the list ----------

async function renderList() {
  const q = el('input', { type: 'search', placeholder: L('Szukaj zgłoszeń…', 'Search reports…'), value: params.get('q') ?? '' });
  const status = el('select', {}, el('option', { value: '', textContent: L('Wszystkie', 'All') }),
    ...Object.entries(STATUS).map(([k, [name]]) => el('option', { value: k, textContent: name, selected: params.get('status') === k })));
  const go = (page = 0) => {
    const p = new URLSearchParams();
    if (q.value.trim()) p.set('q', q.value.trim());
    if (status.value) p.set('status', status.value);
    if (page) p.set('page', String(page));
    history.replaceState(null, '', `/zgloszenia${p.size ? `?${p}` : ''}`);
    return load(p);
  };
  let timer;
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => go(), 250); });
  status.addEventListener('change', () => go());
  const add = el('a', { class: 'btn primary', href: '/zgloszenia?nowe=1' }, icon('fa-solid fa-plus'), L('Nowe zgłoszenie', 'New report'));
  const list = el('div', { class: 'bug-list' });
  const pager = el('div', { class: 'pager' });
  box.replaceChildren(el('div', { class: 'bug-bar' }, q, status, add), list, pager);

  // answers can come back out of order (typing, then a status): only the newest one is shown
  let loads = 0;
  let shown = '';
  let asked;
  async function load(p, quiet = false) {
    const mine = quiet ? loads : ++loads;
    asked = p;
    const ask = () => api('GET', `/v1/bugs?${p}`);
    const res = await (quiet ? ask() : guard(ask));
    if (!res || mine !== loads || (quiet && JSON.stringify(res) === shown)) return;
    shown = JSON.stringify(res);
    list.replaceChildren(...res.bugs.map((b) => el('a', { class: 'glass bug-row', href: `/zgloszenia/${b.id}` },
      statusChip(b.status),
      el('div', { class: 'grow' }, el('h4', { textContent: b.title }),
        el('p', { class: 'muted small', textContent: `#${b.id} · ${writer(b)} · ${ago(b.createdAt)}${b.version ? ` · ${b.version}` : ''}` })),
      el('span', { class: 'count' }, icon('fa-regular fa-comment'), ` ${b.comments}`))));
    if (!res.bugs.length) list.append(el('div', { class: 'glass card muted', textContent: p.size ? L('Nic nie pasuje.', 'Nothing matches.') : me ? L('Nie masz jeszcze zgłoszeń.', 'You have no reports yet.') : L('Zaloguj się, żeby zobaczyć swoje zgłoszenia.', 'Sign in to see your reports.') }));
    const pages = Math.ceil(res.total / res.pageSize);
    pager.replaceChildren();
    if (pages > 1) {
      if (res.page > 0) pager.append(el('button', { onclick: () => go(res.page - 1) }, icon('fa-solid fa-chevron-left'), L('Nowsze', 'Newer')));
      pager.append(el('span', { class: 'muted small', textContent: `${res.page + 1} / ${pages}` }));
      if (res.page + 1 < pages) pager.append(el('button', { onclick: () => go(res.page + 1) }, L('Starsze', 'Older'), icon('fa-solid fa-chevron-right')));
    }
  }
  await load(new URLSearchParams([...params].filter(([k]) => ['q', 'status', 'page'].includes(k))));
  live(() => load(asked, true));
}

// ---------- a new report ----------

async function renderNew() {
  const back = el('a', { href: '/zgloszenia' }, icon('fa-solid fa-arrow-left'), L(' Wszystkie zgłoszenia', ' All reports'));
  if (!me) return box.replaceChildren(back, el('br'), el('br'), signInHint(L('zgłosić błąd', 'report a bug')));
  // from the launcher; an address opened again after a week (or after the report was sent) has nothing left behind it
  const draftId = params.get('szkic') ?? '';
  const draft = draftId ? await api('GET', `/v1/bugs/drafts/${encodeURIComponent(draftId)}`).catch(() => undefined) : undefined;
  const logId = draft?.logId || params.get('log') || '';
  const details = detailsBox(draft?.details, true);
  const withDetails = el('input', { type: 'checkbox', checked: true });
  withDetails.addEventListener('change', () => details.classList.toggle('hidden', !withDetails.checked));
  const title = el('input', { type: 'text', maxLength: 120, placeholder: L('Krótko: co nie działa? (np. „Gra wyłącza się po wejściu na serwer”)', 'In short: what does not work? (e.g. "The game closes after joining a server")'), required: true });
  const body = el('textarea', { maxLength: 8000, required: true,
    placeholder: L('Co robiłeś, co się stało, a co powinno się stać? Czy dzieje się to za każdym razem?', 'What were you doing, what happened, and what should have happened? Does it happen every time?') });
  const log = el('input', { type: 'text', maxLength: 80, placeholder: L('Link do logu (opcjonalnie), np. slashclient.pl/logi/…', 'Link to a log (optional), e.g. slashclient.pl/logs/…'), value: logId ? `${location.origin}/logi/${logId}` : '' });
  const version = el('input', { type: 'text', maxLength: 40, placeholder: L('Wersja launchera (opcjonalnie)', 'Launcher version (optional)'), value: draft?.details.launcher ?? params.get('wersja') ?? '' });
  const send = el('button', { type: 'submit', class: 'primary' }, icon('fa-solid fa-paper-plane'), L('Wyślij zgłoszenie', 'Send the report'));
  const form = el('form', { class: 'glass card bug-form', onsubmit: async (e) => {
    e.preventDefault();
    const logId = /([A-Za-z0-9]{10})\/?$/.exec(log.value.trim())?.[1] ?? '';
    if (log.value.trim() && !logId) return toast(L('To nie wygląda na link do logu SlashClient.', 'This does not look like a link to a SlashClient log.'), true);
    send.disabled = true;
    const res = await guard(() => api('POST', '/v1/bugs', { title: title.value, body: body.value, logId, version: version.value, os: navigator.platform, ...(draft ? { draft: draftId, withDetails: withDetails.checked } : {}) }));
    send.disabled = false;
    if (res) go(`/zgloszenia/${res.bug.id}`);
  } }, el('h3', { textContent: L('Nowe zgłoszenie', 'New report') }),
    el('p', { class: 'muted small', textContent: L('Zgłoszenie zobaczysz tylko Ty i zespół SlashClient.', 'Only you and the SlashClient team will see the report.') }), title, body, el('div', { class: 'row' }, log, version),
    ...(details ? [el('label', { class: 'bug-consent small' }, withDetails, el('span', { textContent: L('Dołącz dane komputera i gry (pomagają znaleźć przyczynę)', 'Include the computer and game details (they help find the cause)') })), details] : []), el('div', { class: 'row' }, send));
  box.replaceChildren(back, el('br'), el('br'), form);
  title.focus();
}

// ---------- one report ----------

/** Where the talk goes on besides this page: the ticket on Discord, and how to get into it. */
function ticketNote(ticket, bug) {
  if (!ticket?.state || !['open', 'confirmed'].includes(bug.status)) return '';
  const mine = bug.author === me?.id;
  const text = ticket.state === 'waiting' ? L('Ticket na Discordzie zaraz powstanie. Odpowiadać możesz też tutaj.', 'The Discord ticket will be there soon. You can reply here too.')
    : mine && !ticket.linked ? L('To zgłoszenie ma ticket na Discordzie. Połącz Discorda z kontem, a dodamy Cię do niego. Odpowiadać możesz też tutaj.', 'This report has a ticket on Discord. Link Discord to your account and we will add you to it. You can reply here too.')
      : L('Rozmowa toczy się też w tickecie na Discordzie: odpowiedzi widać w obu miejscach.', 'The talk also goes on in the Discord ticket: replies show in both places.');
  const link = ticket.state === 'open' && mine && !ticket.linked ? el('a', { class: 'btn', href: L('/konto', '/account'), textContent: L('Połącz Discorda', 'Link Discord') })
    : ticket.url ? el('a', { class: 'btn', href: ticket.url, target: '_blank', rel: 'noopener' }, icon('fa-brands fa-discord'), L(' Otwórz ticket', ' Open the ticket')) : '';
  return el('div', { class: 'row bug-ticket' }, icon('fa-brands fa-discord'), el('span', { class: 'grow small', textContent: text }), link);
}

/** Shows the report; `fresh`: what the server says now, put in place of only what changed (a reply being written stays). */
let parts;
async function renderBug(fresh) {
  const back = el('a', { href: '/zgloszenia' }, icon('fa-solid fa-arrow-left'), L(' Wszystkie zgłoszenia', ' All reports'));
  let res = fresh;
  try {
    res ??= await api('GET', `/v1/bugs/${bugId}`);
  } catch (err) {
    // the report is on screen already: it stays, with the reply being written
    if (parts) return toast(errorText(err), true);
    return box.replaceChildren(back, el('br'), el('br'), el('div', { class: 'glass card muted' }, err.code === 'private' && !me ? signInHint(L('zobaczyć to zgłoszenie', 'see this report')) : err.code === 'private' ? L('To zgłoszenie widzi tylko jego autor i zespół.', 'Only its author and the team can see this report.') : err.code === 'not_found' ? L('Nie ma takiego zgłoszenia.', 'There is no such report.') : L('Nie udało się wczytać zgłoszenia.', 'Could not load the report.')));
  }
  if (!box.isConnected) return;
  const { bug } = res;
  document.title = `#${bug.id} ${bug.title} – SlashClient`;
  const facts = el('div', { class: 'bug-facts' },
    el('span', { class: 'chip' }, bug.authorAvatar ? face(bug) : icon(bug.authorName ? 'fa-brands fa-discord' : 'fa-regular fa-user'), writer(bug)),
    el('span', { class: 'chip', title: fmtDate(bug.createdAt) }, icon('fa-regular fa-clock'), ago(bug.createdAt)),
    bug.version ? el('span', { class: 'chip' }, icon('fa-solid fa-code-branch'), bug.version) : '',
    bug.os ? el('span', { class: 'chip' }, icon('fa-solid fa-desktop'), bug.os) : '',
    bug.logId ? el('a', { class: 'chip blue', href: `/logi/${bug.logId}` }, icon('fa-solid fa-file-lines'), 'Log') : '');
  const head = el('div', { class: 'bug-head' }, el('h3', { textContent: bug.title }), statusChip(bug.status));
  const card = el('div', { class: 'glass card' }, head, el('span', { class: 'muted small', textContent: `#${bug.id}` }), el('p', { class: 'bug-body', textContent: bug.body }), facts, detailsBox(bug.details), ticketNote(res.ticket, bug));
  const closeOwn = res.canClose && !res.canSetStatus ? el('button', { onclick: async () => {
    if (await confirmModal({ title: L('Zamknąć zgłoszenie?', 'Close the report?'), text: L('Zrób to, gdy problem jest rozwiązany. Zespół może je otworzyć ponownie.', 'Do it when the problem is solved. The team can open it again.'), ok: L('Zamknij', 'Close') })
      && await guard(() => api('PATCH', `/v1/bugs/${bug.id}`, { status: 'closed' }))) renderBug();
  } }, icon('fa-solid fa-check'), L('Zamknij zgłoszenie', 'Close the report')) : '';
  if (closeOwn) card.append(el('div', { class: 'row', style: 'margin-top:14px' }, closeOwn));
  // `canSetStatus`: support too; an older server says only canModerate
  if (res.canSetStatus ?? res.canModerate) {
    const pick = el('select', {}, ...Object.entries(STATUS).map(([k, [name]]) => el('option', { value: k, textContent: name, selected: k === bug.status })));
    pick.addEventListener('change', async () => {
      if (await guard(() => api('PATCH', `/v1/bugs/${bug.id}`, { status: pick.value }))) {
        toast(L('Zmieniono status', 'Status changed'));
        renderBug();
      } else pick.value = bug.status;
    });
    const remove = el('button', { class: 'danger', onclick: async () => {
      if (!await confirmModal({ title: L('Usunąć to zgłoszenie?', 'Delete this report?'), text: L('Razem z komentarzami.', 'Together with its comments.'), ok: L('Usuń', 'Delete'), okIcon: 'fa-solid fa-trash', danger: true })) return;
      if (await guard(() => api('DELETE', `/v1/bugs/${bug.id}`))) go('/zgloszenia');
    } }, icon('fa-solid fa-trash'), L('Usuń', 'Delete'));
    card.append(el('div', { class: 'row', style: 'margin-top:14px' }, el('span', { class: 'muted small', textContent: 'Status:' }), pick, res.canModerate ? remove : ''));
  }

  const comments = () => el('div', { class: 'comments' }, ...res.comments.map((c) => {
    const { staff } = c;
    const del = me && (res.canModerate || c.author === me.id) ? el('button', { class: 'chip', title: L('Usuń komentarz', 'Delete the comment'), onclick: async () => {
      if (await confirmModal({ title: L('Usunąć komentarz?', 'Delete the comment?'), ok: L('Usuń', 'Delete'), danger: true }) && await guard(() => api('DELETE', `/v1/bugs/${bug.id}/comments/${c.id}`))) renderBug();
    } }, icon('fa-solid fa-xmark')) : '';
    // as in a chat: whoever wrote the report on the left, the team on the right
    return el('div', { class: `glass comment${staff ? ' staff' : ''}${staff && c.author !== bug.author ? ' right' : ''}` },
      el('div', { class: 'who' }, face(c), el('b', { textContent: c.authorHandle ? author(c.authorHandle) : c.name || author(null) }), c.discord ? el('span', { class: 'chip', title: L('Napisane w tickecie na Discordzie', 'Written in the ticket on Discord') }, icon('fa-brands fa-discord')) : '', staff ? c.rank ? rankChip(c.rank, english()) : el('span', { class: 'chip blue', textContent: L('Zespół', 'Team') }) : '',
        el('span', { class: 'muted small', title: fmtDate(c.createdAt), textContent: ago(c.createdAt) }), el('span', { class: 'push' }), del),
      el('p', { textContent: c.body }));
  }));
  const reply = () => {
    if (!me) return el('div', { style: 'margin-top:10px' }, signInHint(L('odpowiedzieć', 'reply')));
    if (res.canReply === false) return el('div', { class: 'glass card muted', style: 'margin-top:10px', textContent: L('Zgłoszenie jest zamknięte. Problem wrócił? Załóż nowe.', 'The report is closed. Is the problem back? Write a new one.') });
    const text = el('textarea', { maxLength: 4000, placeholder: L('Odpowiedz…', 'Reply…'), style: 'min-height:90px' });
    const submit = el('button', { type: 'submit', class: 'primary' }, icon('fa-solid fa-reply'), L('Odpowiedz', 'Reply'));
    return el('form', { class: 'glass card bug-form', style: 'margin-top:10px', onsubmit: async (e) => {
      e.preventDefault();
      const sent = text.value;
      if (!sent.trim()) return;
      // a second click while it is on its way would post it twice
      submit.disabled = true;
      const done = await guard(() => api('POST', `/v1/bugs/${bug.id}/comments`, { body: sent }));
      submit.disabled = false;
      if (!done) return;
      if (text.value === sent) text.value = '';
      renderBug();
    } }, text, el('div', { class: 'row' }, submit));
  };
  // each part with what it is made of: one that says the same is left as it is
  const { comments: said, canReply } = res;
  const next = [
    [JSON.stringify({ ...res, comments: 0, bug: { ...bug, updatedAt: 0, comments: 0 } }), () => card],
    [JSON.stringify(said), () => el('div', {}, el('h4', { style: 'margin-top:22px', textContent: said.length ? L(`Odpowiedzi (${said.length})`, `Replies (${said.length})`) : L('Brak odpowiedzi', 'No replies') }), comments())],
    [String(canReply), reply],
  ].map(([key, make], i) => {
    const old = parts?.[i];
    if (old?.key === key) return old;
    const node = make();
    old?.node.replaceWith(node);
    return { key, node };
  });
  if (!parts) box.replaceChildren(back, el('br'), el('br'), ...next.map((p) => p.node));
  parts = next;
}

me = token.get() ? await api('GET', '/v1/me').catch(() => undefined) : undefined;
if (box.isConnected) {
  renderNav();
  // awaited: the site's router shows the page once its list or report is in, not empty first
  if (bugId) {
    await renderBug();
    if (parts) live(async () => {
      const before = parts;
      const res = await api('GET', `/v1/bugs/${bugId}`);
      // the player's own reply or status got here first: this answer is older than what is shown
      if (parts === before) await renderBug(res);
    });
  }
  else if (params.get('nowe')) await renderNew();
  else await renderList();
}
