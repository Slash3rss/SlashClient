// The admin panel's "Bot Discord": how the bot is doing, its status, About me and switches, a restart, and below
// what it writes to its console (it sends the lines itself, server/src/botLog.ts), refreshed on its own.
import { $, ago, api, changedFrom, confirmModal, el, errorText, guard, icon, toast, watchUnsaved } from './common.js';

const state = { q: '', errors: false, live: true };
const EVERY = 3000;
const LIMIT = 3000;

const stamp = (at) => new Date(at).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

const PRESENCE = [['online', 'Dostępny (zielona kropka)'], ['idle', 'Zaraz wracam (żółta)'], ['dnd', 'Nie przeszkadzać (czerwona)'], ['invisible', 'Niewidoczny']];
const EMOJI = /\{(\w+)\}/g;
/** Discord's limit of the About me, and what one of the bot's emoji takes of it. */
const ABOUT_MAX = 400, EMOJI_LENGTH = 25;

/** The bot's settings: the look of its profile and what it does. */
function form(res) {
  const s = res.settings, names = res.info?.emojis ?? [], ids = res.info?.emojiIds ?? {};
  const presence = el('select', {}, ...PRESENCE.map(([value, textContent]) => el('option', { value, textContent, selected: value === s.presence })));
  const status = el('input', { type: 'text', value: s.status, maxLength: 128 });
  // nothing saved here yet: what the bot has now
  const about = el('textarea', { rows: 9, value: s.about || res.info?.about || '', maxLength: ABOUT_MAX });
  const left = el('small', { class: 'muted' });
  const length = () => about.value.trim().replace(EMOJI, (m, name) => (names.includes(name) ? 'x'.repeat(EMOJI_LENGTH) : m)).length;
  const count = () => {
    left.textContent = `${length()} z ${ABOUT_MAX} znaków (emoji bota liczy się za ${EMOJI_LENGTH})`;
    left.style.color = length() > ABOUT_MAX ? '#fca5a5' : '';
  };
  about.addEventListener('input', count);
  count();
  const put = (name) => {
    about.setRangeText(`{${name}}`, about.selectionStart, about.selectionEnd, 'end');
    about.focus();
    count();
  };
  const tickets = el('input', { type: 'checkbox', checked: s.tickets }), fromDiscord = el('input', { type: 'checkbox', checked: s.fromDiscord }), roles = el('input', { type: 'checkbox', checked: s.roles });
  const field = (label, input, ...note) => el('label', { class: 'field' }, el('span', { textContent: label }), input, ...note);
  const opt = (label, input) => el('label', { class: 'opt' }, label, el('span', { class: 'switch' }, input, el('span')));
  const read = () => ({ 'bot.presence': presence.value, 'bot.status': status.value, 'bot.about': about.value, 'bugs.tickets': tickets.checked, 'bugs.fromDiscord': fromDiscord.checked, 'discordRoles.enabled': roles.checked });
  let first = read();
  const save = async (e) => {
    e.preventDefault();
    if (length() > ABOUT_MAX) return toast('Opis „O mnie” jest za długi.', true);
    // only what was changed here: another admin may have changed the rest meanwhile
    const now = read();
    const values = changedFrom(first, now);
    if (!Object.keys(values).length) return toast('Bez zmian.');
    if (!await guard(() => api('POST', '/v1/admin/settings', { values }))) return;
    first = now;
    toast('Zapisane. Bot weźmie zmiany w kilkanaście sekund.');
  };
  const node = el('form', { class: 'glass card ach-editor', onsubmit: save },
    el('div', { class: 'row two' }, field('Status (tekst pod nickiem)', status), field('Kropka przy bocie', presence)),
    field('O mnie', about, left),
    names.length ? el('details', {}, el('summary', { textContent: 'Wstaw emoji bota' }),
      el('div', { class: 'row', style: 'flex-wrap:wrap;margin-top:8px' }, ...names.map((n) => el('button', { type: 'button', class: 'small', title: `{${n}}`, ariaLabel: n, style: 'padding:0 10px', onclick: () => put(n) },
        ids[n] ? el('img', { src: `https://cdn.discordapp.com/emojis/${ids[n]}.webp?size=48`, alt: '', width: 22, height: 22, loading: 'lazy', referrerPolicy: 'no-referrer' }) : `{${n}}`)))) : '',
    opt('Tickety na Discordzie ze zgłoszeń ze strony', tickets), opt('Zgłoszenia z Discorda na stronie (formularz „Zgłoś błąd”)', fromDiscord), opt('Role na Discordzie za rangi', roles),
    el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary' }, icon('fa-solid fa-check'), 'Zapisz')));
  watchUnsaved(node, () => Object.keys(changedFrom(first, read())).length > 0);
  return node;
}

export async function botLogPage() {
  const main = $('#main');
  const res = await guard(() => api('GET', '/v1/admin/bot-log'));
  if (!res || !main.isConnected) return;
  let lines = res.lines;

  const q = el('input', { type: 'search', placeholder: 'Szukaj w logach…', value: state.q });
  const errors = el('input', { type: 'checkbox', checked: state.errors });
  const live = el('input', { type: 'checkbox', checked: state.live });
  const toggle = (input, text) => el('label', { class: 'row small' }, el('span', { class: 'switch' }, input, el('span')), text);
  const status = el('span', { class: 'chip' });
  const facts = el('div', { class: 'glass card row', style: 'flex-wrap:wrap;margin-bottom:16px' });
  const restart = el('button', { type: 'button', onclick: async () => {
    if (!await confirmModal({ title: 'Zrestartować bota?', text: 'Nie będzie go na Discordzie przez kilkanaście sekund.', ok: 'Restartuj' })) return;
    if (await guard(() => api('POST', '/v1/admin/bot/restart'))) toast('Bot zaraz się zrestartuje.');
  } }, icon('fa-solid fa-rotate'), 'Restartuj');
  const box = el('div', { class: 'glass bot-log', role: 'log', tabIndex: 0 });

  const showStatus = (r) => {
    // the bot asks for work all the time, at least once a minute
    const on = Date.now() - r.seenAt < 100_000;
    const i = r.info;
    restart.disabled = !on || !i;
    facts.hidden = !i;
    if (i) {
      facts.replaceChildren(el('b', { textContent: i.tag }),
        el('span', { class: 'chip', textContent: `Serwery: ${i.servers}` }), el('span', { class: 'chip', textContent: `Osoby: ${i.members}` }),
        on ? el('span', { class: 'chip', textContent: `Ping: ${i.ping} ms` }) : '', el('span', { class: 'chip', textContent: `Uruchomiony ${ago(i.startedAt)}`, title: stamp(i.startedAt) }),
        i.problem ? el('span', { class: 'chip red', textContent: i.problem }) : '');
    }
    status.className = `chip ${on ? 'green' : 'red'}`;
    status.replaceChildren(icon('fa-solid fa-circle'), !r.hasToken ? 'Brak tokenu bota w Ustawieniach' : on ? 'Bot działa' : r.seenAt ? `Bot milczy od: ${ago(r.seenAt)}` : 'Bot się nie odzywa');
  };
  const fits = (l) => (!state.errors || l.error) && (!state.q || l.text.toLowerCase().includes(state.q.toLowerCase()));
  const row = (l) => el('div', { class: `line${l.error ? ' error' : ''}` }, el('time', { textContent: stamp(l.at) }), el('span', { textContent: l.text }));
  const toEnd = () => { box.scrollTop = box.scrollHeight; };
  const draw = () => {
    const shown = lines.filter(fits);
    box.replaceChildren(...(shown.length ? shown.map(row) : [el('p', { class: 'muted', textContent: lines.length ? 'Nic nie pasuje.' : 'Bot nic jeszcze nie przysłał.' })]));
    toEnd();
  };
  async function refresh() {
    if (!state.live || document.hidden) return;
    let r;
    try {
      r = await api('GET', `/v1/admin/bot-log?after=${lines.at(-1)?.id ?? 0}`);
    } catch (err) {
      status.className = 'chip gold';
      status.textContent = `Serwer nie odpowiada: ${errorText(err)}`;
      return;
    }
    showStatus(r);
    // two refreshes at once (a slow answer) do not show a line twice
    const fresh = r.lines.filter((l) => l.id > (lines.at(-1)?.id ?? 0));
    if (!fresh.length) return;
    // follows the newest line only when the reader is at the end
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const at = box.scrollTop;
    lines = [...lines, ...fresh].slice(-LIMIT);
    draw();
    if (!atEnd) box.scrollTop = at;
  }

  q.addEventListener('input', () => { state.q = q.value.trim(); draw(); });
  errors.addEventListener('change', () => { state.errors = errors.checked; draw(); });
  live.addEventListener('change', () => { state.live = live.checked; refresh(); });
  main.replaceChildren(
    el('div', { class: 'page-head' }, el('h1', { textContent: 'Bot Discord' }), status, restart),
    facts, form(res), el('h2', { textContent: 'Konsola', style: 'margin-top:24px' }),
    el('p', { class: 'muted', textContent: 'To, co bot z Discorda pisze w swojej konsoli: weryfikacje, tickety, zgłoszenia i błędy. Zostaje 3000 najnowszych linii, najwyżej 14 dni.' }),
    el('div', { class: 'row req-bar' }, q, toggle(errors, 'Tylko błędy'), toggle(live, 'Na żywo')), box);
  showStatus(res);
  draw();
  // each opening of the tab stops its own: the page may have been opened again before this answer came
  const timer = setInterval(() => (box.isConnected ? void refresh() : clearInterval(timer)), EVERY);
}
