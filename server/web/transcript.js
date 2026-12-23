// The talk of a closed Discord ticket (/rozmowa/<id>): the player on the left, the team and the bot on the right.
// Only that player and the team can see it.
import { $, L, api, avatarEl, el, english, fmtDate, icon, localizePage, token } from './common.js';
import { rankChip } from './ranks.js';

localizePage();

const badge = (m) => (m.bot ? el('span', { class: 'chip', textContent: 'Bot' })
  : !m.staff ? '' : m.rank ? rankChip(m.rank, english()) : el('span', { class: 'chip blue', textContent: L('Zespół', 'Team') }));

/** The account page brings the player back here after signing in (afterSignIn in account.js). */
function signIn() {
  $('#talk-meta').textContent = L('Zaloguj się przez Discorda, na którym był ticket. Rozmowę widzisz tylko Ty i zespół SlashClient.', 'Sign in with the Discord account the ticket was on. Only you and the SlashClient team can see the conversation.');
  $('#talk').replaceChildren(el('div', { class: 'row' }, el('a', { class: 'btn primary', href: L('/konto', '/account'), onclick: () => {
    try {
      sessionStorage.setItem('slashclient.back', location.pathname);
    } catch {}
  } }, icon('fa-solid fa-right-to-bracket'), L('Zaloguj się', 'Sign in'))));
}

if (!token.get()) signIn();
else try {
  const talk = await api('GET', `/v1/transcripts/${encodeURIComponent(location.pathname.split('/')[2] ?? '')}`);
  $('#talk-title').textContent = `#${talk.name}`;
  document.title = `#${talk.name} – SlashClient`;
  $('#talk-meta').textContent = L(`Zapis z ${fmtDate(talk.createdAt)} · zniknie ${fmtDate(talk.expiresAt)} · widzi go tylko autor ticketu i zespół SlashClient`,
    `Saved ${fmtDate(talk.createdAt)} · expires ${fmtDate(talk.expiresAt)} · only the ticket's author and the SlashClient team can see it`);
  $('#talk').replaceChildren(...talk.messages.map((m) => el('div', { class: `glass comment${m.staff ? ' staff' : ''}${m.staff || m.bot ? ' right' : ''}` },
    el('div', { class: 'who' }, avatarEl(m), el('b', { textContent: m.name }), badge(m), el('span', { class: 'muted small', textContent: fmtDate(m.at) })),
    el('p', { textContent: m.body }))));
} catch (err) {
  if (err.status === 401) signIn();
  else $('#talk-meta').textContent = err.code === 'private' ? L('To nie Twoja rozmowa. Jeśli to był Twój ticket, połącz tego Discorda z kontem na stronie „Twoje konto”.', 'This is not your conversation. If the ticket was yours, link that Discord account on the "Your account" page.')
    : err.code === 'not_found' ? L('Nie ma takiej rozmowy albo jej czas minął.', 'There is no such conversation, or its time is up.')
    : L('Nie udało się wczytać rozmowy. Odśwież stronę za chwilę.', 'Could not load the conversation. Refresh the page in a moment.');
}
