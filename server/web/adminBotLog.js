// The admin panel's "Konsola bota": what the Discord bot writes to its console (it sends the lines itself,
// server/src/botLog.ts), refreshed on its own, with a search and errors only.
import { $, ago, api, el, errorText, guard, icon } from './common.js';

const state = { q: '', errors: false, live: true };
const EVERY = 3000;
const LIMIT = 3000;
let timer;

const stamp = (at) => new Date(at).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export async function botLogPage() {
  clearInterval(timer);
  const main = $('#main');
  const res = await guard(() => api('GET', '/v1/admin/bot-log'));
  if (!res) return;
  let lines = res.lines;

  const q = el('input', { type: 'search', placeholder: 'Szukaj w logach…', value: state.q });
  const errors = el('input', { type: 'checkbox', checked: state.errors });
  const live = el('input', { type: 'checkbox', checked: state.live });
  const toggle = (input, text) => el('label', { class: 'row small' }, el('span', { class: 'switch' }, input, el('span')), text);
  const status = el('span', { class: 'chip' });
  const box = el('div', { class: 'glass bot-log', role: 'log', tabIndex: 0 });

  const showStatus = (r) => {
    // the bot asks for work all the time, at least once a minute
    const on = Date.now() - r.seenAt < 100_000;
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
    if (!box.isConnected) return clearInterval(timer);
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
    el('div', { class: 'page-head' }, el('h1', { textContent: 'Konsola bota' }), status),
    el('p', { class: 'muted', textContent: 'To, co bot z Discorda pisze w swojej konsoli: weryfikacje, tickety, zgłoszenia i błędy. Zostaje 3000 najnowszych linii, najwyżej 14 dni.' }),
    el('div', { class: 'row req-bar' }, q, toggle(errors, 'Tylko błędy'), toggle(live, 'Na żywo')), box);
  showStatus(res);
  draw();
  timer = setInterval(refresh, EVERY);
}
