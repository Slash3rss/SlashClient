// The admin panel's "Światy LAN": the worlds players have open to LAN for friends right now, who joined
// through the relay and how much of the day's share the host has used. Only a view: the name and port come
// from launchers 0.9.89 and newer. The relay's limits are in Ustawienia.
import { $, ago, api, avatarEl, el, guard, icon } from './common.js';

const mb = (b) => `${(b / 1024 / 1024).toLocaleString('pl-PL', { maximumFractionDigits: 1 })} MB`;
const person = (u) => el('div', { class: 'who' }, avatarEl(u), el('div', {}, el('b', { textContent: u.name }),
  el('small', {}, el('a', { href: `/u/${encodeURIComponent(u.handle)}`, target: '_blank', textContent: `@${u.handle}` }))));

export async function lanPage() {
  const main = $('#main');
  const res = await guard(() => api('GET', '/v1/admin/lan'));
  if (!res) return;
  const rows = res.worlds.map((w) => el('tr', {},
    el('td', {}, person(w.host)),
    el('td', { textContent: w.name || '—' }),
    el('td', { textContent: w.version || '—' }),
    el('td', { textContent: w.port ?? '—' }),
    el('td', { textContent: ago(w.since), title: new Date(w.since).toLocaleString('pl-PL') }),
    el('td', {}, ...(w.guests.length ? w.guests.map((g) => el('div', { title: `Dołączył(a): ${ago(g.at)}` }, person(g))) : [el('span', { class: 'muted', textContent: 'nikt' })])),
    el('td', { textContent: `${mb(w.bytesToday)} z ${mb(res.dailyBytes)}` })));
  main.replaceChildren(
    el('div', { class: 'page-head' }, el('h1', { textContent: `Światy LAN (${res.worlds.length})` }),
      el('button', { type: 'button', onclick: lanPage }, icon('fa-solid fa-rotate'), 'Odśwież')),
    el('p', { class: 'muted', textContent: 'Światy otwarte teraz w LAN przez graczy zalogowanych w launcherze, także niewidocznych. Na liście są tylko znajomi, którzy dołączyli przez nasz przekaźnik, bez osób z domowej sieci. Nazwę świata i port wysyła launcher od wersji 0.9.89; port działa tylko w domowej sieci gospodarza. Po restarcie serwera czas i MB liczą się od nowa.' }),
    rows.length ? el('div', { class: 'glass card scroll-x' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Gospodarz', 'Świat', 'Wersja', 'Port', 'Otwarty', 'Dołączyli', 'Przekaźnik dziś'].map((h) => el('th', { textContent: h })))), el('tbody', {}, ...rows)))
      : el('p', { class: 'muted', textContent: 'Nikt nie ma teraz otwartego świata.' }));
}
