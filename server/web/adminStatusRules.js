// The admin panel's "Statusy z listy graczy" (under Partnerzy): per server, how SlashClient HUD reads
// the text over and under the tab list (a line, a regex with named groups, a table of names) into the
// short status friends see ("Gra na SkyUp.pl · S3 (Wyspy)"), and what Discord shows there. The
// server checks every pattern (both the game's Java and JavaScript must read it alike, and nothing
// that backtracks for long); "Sprawdź" runs a rule against a pasted header. Changes go to the log.
import { api, changedFrom, confirmModal, el, errorText, icon, redraw, toast, watchUnsaved } from './common.js';

const ERRORS = {
  bad_server: 'Zły adres serwera (np. skyup.pl).', bad_name: 'Nazwa do 48 znaków.', bad_strip: 'Znaki do obcięcia: do 16.',
  bad_extractors: 'Od 1 do 6 odczytów.', bad_source: 'Źródło: nagłówek, stopka albo pasek bossa.', bad_line: 'Linia od 0 (cały tekst) do 20.',
  bad_pattern: 'Wzorzec się nie kompiluje albo używa czegoś, czego gra nie odczyta tak samo.', bad_pattern_length: 'Wzorzec: od 1 do 200 znaków.',
  bad_pattern_escape: 'Dozwolone są tylko \\d \\w \\s \\b (i wielkie), \\n \\t, \\uXXXX i znaki interpunkcyjne po \\.',
  bad_pattern_group: 'Grupy: (?: (?= (?! (?<= (?<! i (?<nazwa> (litery i cyfry, bez powtórzeń nazw).',
  bad_pattern_class: 'Zbiór znaków bez zagnieżdżonych [ ] i bez &&.', bad_pattern_brace: 'Zły kwantyfikator {n,m}.',
  bad_pattern_nested: 'Wzorzec mógłby długo się wykonywać: powtarzana grupa z kwantyfikatorem lub | w środku, albo więcej niż 3 * + {n,}.',
  bad_pattern_no_group: 'Każdy odczyt potrzebuje grupy z nazwą, np. (?<sector>…).',
  bad_map: 'Tabela nazw: do 50 par, każda strona do 40 znaków.', bad_template: 'Szablon (do 64 znaków) z co najmniej jednym {nazwa} z grup odczytów.',
  bad_discord: 'Zły opis Discorda.', bad_discord_text: 'Teksty Discorda do 128 znaków; w szablonach tylko {server}, {detail} i nazwy grup.',
  bad_badge: 'Mała ikonka na czas: nazwa grupy z odczytów i obrazek.',
  bad_variant: 'Warianty: do 6, każdy z nazwą grupy z odczytów.', bad_variant_hold: 'Czasy wariantu: od 0 do 300 s.',
  bad_variant_empty: 'Wariant potrzebuje statusu, linii Discorda albo obrazka.',
  bad_image: 'Obrazek: adres https (do 256 znaków) albo klucz zasobu aplikacji Discord.', exists: 'Ten serwer ma już regułę.',
};
const fail = (err) => toast(ERRORS[err?.code] ?? errorText(err), true);
const call = (...args) => api(...args).catch((err) => { fail(err); return undefined; });

const EMPTY = { server: '', name: '', enabled: true, strip: '»« ', extractors: [{ source: 'header', line: 1, pattern: '' }], map: {}, template: '', discord: {}, variants: [] };
const SAMPLE = '§8» §b§lSkyUP §7- §fAnyBlock §8«\n§8» §eS3 (Wyspy) §8«';

let data;
let box;

/** The section, filled once the rules come. */
export function statusRulesSection() {
  box = el('section', { class: 'status-rules' });
  load();
  return box;
}

async function load() {
  data = await call('GET', '/v1/admin/status-rules');
  if (data) draw();
}

const field = (label, input, hint) => el('label', { class: 'st-field' }, el('span', { textContent: label }), input, hint ? el('small', { class: 'muted', textContent: hint }) : '');
const text = (value, placeholder, max) => el('input', { type: 'text', value: value ?? '', placeholder: placeholder ?? '', maxLength: max ?? 256 });

let news = 0;

/** The section with what the server has now; `saved` is the card just saved, removed or cancelled (see `redraw`). */
function draw(saved) {
  const add = el('button', { type: 'button', onclick: () => box.querySelector('.sr-list').prepend(card(EMPTY)) }, icon('fa-solid fa-plus'), 'Nowa reguła');
  // the new rules not saved yet are only here, so they are carried over
  const fresh = [...box.querySelectorAll('.sr-card')].filter((c) => c.dataset.keep.startsWith('new:') && c.dataset.keep !== saved);
  redraw(box, saved,
    el('div', { class: 'row' }, el('h2', { class: 'grow sup-h', textContent: 'Statusy z listy graczy (Tab)' }), add),
    el('p', { class: 'muted', textContent: 'Mod czyta tekst nad i pod listą graczy serwera i robi z niego krótki status, który znajomi widzą obok serwera (launcher i okno znajomych w grze), np. „Gra na SkyUp.pl · S3 (Wyspy)”. Tylko u graczy, którzy pokazują znajomym serwer. Kody kolorów (§) są usuwane, linie przycinane ze znaków z pola „Obcinaj” i spacji. Wzorzec to wyrażenie regularne z grupami z nazwą, np. (?<sector>…); wartości można przemianować w tabeli nazw; szablon składa status z grup. Reguła działa też na subdomenach (play.skyup.pl).' }),
    defaultsCard(),
    el('div', { class: 'sr-list partner-list' }, ...fresh, ...(data.rules.length ? data.rules.map(card) : [el('p', { class: 'muted', textContent: 'Nie ma jeszcze reguł.' })])));
}

function defaultsCard() {
  const d = data.defaults;
  const largeImage = text(d.largeImage, 'https://… albo klucz, np. logo'), largeText = text(d.largeText, 'SlashClient', 128);
  const smallImage = text(d.smallImage, 'https://… (opcjonalnie)'), smallText = text(d.smallText, '', 128);
  const read = () => ({ largeImage: largeImage.value, largeText: largeText.value, smallImage: smallImage.value, smallText: smallText.value });
  const first = read();
  const node = el('div', { class: 'glass card', dataset: { keep: 'defaults' } },
    el('h3', { textContent: 'Discord: domyślny wygląd' }),
    el('p', { class: 'muted small', textContent: 'Obrazki w Rich Presence, gdy żadna reguła nie pasuje do serwera (albo reguła nie ma własnych). Puste: logo SlashClient. Obrazek to adres https (Discord pokazuje obrazki z zewnątrz) albo klucz zasobu z aplikacji Discord.' }),
    el('div', { class: 'sr-grid' }, field('Duży obrazek', largeImage), field('Tekst dużego obrazka', largeText), field('Mały obrazek', smallImage), field('Tekst małego obrazka', smallText)),
    el('button', { type: 'button', class: 'primary', onclick: async () => {
      const res = await call('POST', '/v1/admin/status-defaults', changedFrom(first, read()));
      if (res) { data = res; toast('Zapisano.'); draw('defaults'); }
    } }, icon('fa-solid fa-check'), 'Zapisz'));
  watchUnsaved(node, () => Object.keys(changedFrom(first, read())).length > 0);
  return node;
}

function card(r) {
  const keep = r.id ? `rule:${r.id}` : `new:${++news}`;
  const server = text(r.server, 'skyup.pl', 253), name = text(r.name, 'SkyUp.pl', 48), strip = text(r.strip, '»« ', 16), template = text(r.template, '{sector}', 64);
  const enabled = el('input', { type: 'checkbox', checked: r.enabled !== false });
  const rows = el('div', { class: 'sr-extractors' });
  const extractorRow = (x) => {
    const source = el('select', {}, el('option', { value: 'header', textContent: 'Nagłówek' }), el('option', { value: 'footer', textContent: 'Stopka' }), el('option', { value: 'bossbar', textContent: 'Pasek bossa' }));
    source.value = x.source;
    const line = el('input', { type: 'number', min: 0, max: 20, value: x.line ?? 1, title: 'Linia (0: cały tekst)', class: 'sr-line' });
    const pattern = el('input', { type: 'text', value: x.pattern ?? '', placeholder: '^(?<sector>S\\d{1,2}(?: \\([^()]{1,24}\\))?)$', maxLength: 200, class: 'grow sr-pattern', spellcheck: false });
    const row = el('div', { class: 'row sr-extractor' }, source, line, pattern, el('button', { type: 'button', class: 'icon-btn danger', title: 'Usuń odczyt', onclick: () => row.remove() }, icon('fa-solid fa-xmark')));
    row.read = () => ({ source: source.value, line: Number(line.value), pattern: pattern.value });
    return row;
  };
  for (const x of r.extractors) rows.append(extractorRow(x));
  const map = el('textarea', { rows: 3, placeholder: 'LOBBY = Lobby', value: Object.entries(r.map ?? {}).map(([k, v]) => `${k} = ${v}`).join('\n') });
  const d = r.discord ?? {};
  const details = text(d.details, 'Gra na {server}', 128), state = text(d.state, '{sector}', 128);
  const largeImage = text(d.largeImage, 'https://…/logo.png'), largeText = text(d.largeText, 'SkyUp.pl', 128), smallImage = text(d.smallImage, ''), smallText = text(d.smallText, '', 128);
  const badgeWhen = text(d.badgeWhen, 'dungeon', 32), badgeImage = text(d.badgeImage, 'https://…/dungeon.png'), badgeText = text(d.badgeText, 'Dungeon poz. {dungeon}', 128);

  // statuses for a while: the first whose group is known (and held long enough in the game) wins
  const variantRows = el('div', { class: 'sr-variants' });
  const variantRow = (v) => {
    const when = text(v.when, 'job', 32), hold = el('input', { type: 'number', min: 0, max: 300, value: v.hold ?? 5, title: 'Sekundy', class: 'sr-line' });
    const keep = el('input', { type: 'number', min: 0, max: 300, value: v.keep ?? 5, title: 'Sekundy', class: 'sr-line' });
    const vTemplate = text(v.template, '{sector} · {job}', 64), vState = text(v.state, 'Pracuje: {job}', 128), image = text(v.image, 'https://…/praca.png'), vText = text(v.text, '{job}', 128);
    const row = el('div', { class: 'glass card sr-variant' },
      el('div', { class: 'sr-grid' }, field('Gdy jest grupa', when, 'nazwa grupy z odczytów, np. job'), field('Po ilu sekundach', hold, 'tyle musi być widoczna bez przerwy; krótsze mignięcie nie zmienia statusu'),
        field('Zostaje po zniknięciu (s)', keep, 'np. przerwa między blokami; inna praca na chwilę jej nie zastąpi'),
        field('Status u znajomych', vTemplate, 'puste: szablon reguły'), field('Discord: dolna linia', vState, 'puste: jak w regule'),
        field('Discord: mała ikonka', image, 'https://… albo klucz zasobu; {job} wstawia nazwę małymi literami bez polskich znaków: praca_{job} → praca_gornik; puste: jak w regule'), field('Tekst ikonki', vText)),
      el('div', { class: 'row' }, el('div', { class: 'grow' }), el('button', { type: 'button', class: 'icon-btn danger', title: 'Usuń wariant', onclick: () => row.remove() }, icon('fa-solid fa-xmark'))));
    row.read = () => ({ when: when.value, hold: Number(hold.value), keep: Number(keep.value), template: vTemplate.value, state: vState.value, image: image.value, text: vText.value });
    return row;
  };
  for (const v of r.variants ?? []) variantRows.append(variantRow(v));

  const read = () => ({
    server: server.value, name: name.value, enabled: enabled.checked, strip: strip.value, template: template.value,
    extractors: [...rows.children].map((row) => row.read()),
    variants: [...variantRows.children].map((row) => row.read()),
    map: map.value.split('\n').map((l) => l.split('=')).filter((p) => p.length >= 2 && p[0].trim()).map(([k, ...v]) => [k.trim(), v.join('=').trim()]),
    discord: { details: details.value, state: state.value, largeImage: largeImage.value, largeText: largeText.value, smallImage: smallImage.value, smallText: smallText.value, badgeWhen: badgeWhen.value, badgeImage: badgeImage.value, badgeText: badgeText.value },
  });

  const header = el('textarea', { rows: 2, value: r.server === 'skyup.pl' || !r.id ? SAMPLE : '', placeholder: 'Nagłówek listy graczy (linie jak w grze, kody § mogą zostać)' });
  const footer = el('textarea', { rows: 2, placeholder: 'Stopka (opcjonalnie)' });
  const bossbar = el('textarea', { rows: 1, placeholder: 'Paski bossa (opcjonalnie), np. Dungeon poz. 3' });
  const result = el('div', { class: 'small sr-result' });
  const preview = el('button', { type: 'button', onclick: async () => {
    const res = await call('POST', '/v1/admin/status-preview', { rule: read(), header: header.value, footer: footer.value, bossbar: bossbar.value });
    if (!res) return;
    const vals = Object.entries(res.values).map(([k, v]) => `${k} = ${v}`).join(', ') || 'nic';
    result.replaceChildren(
      el('div', {}, 'Status: ', el('b', { textContent: res.detail ?? '(brak — nic nie pasuje)' })),
      el('div', { class: 'muted', textContent: `Grupy: ${vals}${res.variant != null ? ` · wariant ${res.variant + 1}` : ''}` }),
      el('div', { class: 'muted', textContent: `Discord: ${res.discord.details || '(domyślnie)'} · ${res.discord.state || '(domyślnie)'}${res.discord.badge ? ` · mała ikonka: ${res.discord.badge}` : ''}` }));
  } }, icon('fa-solid fa-flask'), 'Sprawdź');

  const first = read();
  const save = el('button', { type: 'button', class: 'primary', onclick: async () => {
    // only what was changed here: another admin may have changed the rest meanwhile
    const res = await (r.id ? call('POST', `/v1/admin/status-rules/${r.id}`, changedFrom(first, read())) : call('POST', '/v1/admin/status-rules', read()));
    if (res) { data = res; toast('Zapisano.'); draw(keep); }
  } }, icon('fa-solid fa-check'), 'Zapisz');
  const remove = el('button', { type: 'button', class: 'danger', onclick: async () => {
    if (!r.id) return draw(keep);
    if (!await confirmModal({ title: `Usunąć regułę statusów dla ${r.server}?`, ok: 'Usuń', okIcon: 'fa-solid fa-trash-can', danger: true })) return;
    const res = await call('DELETE', `/v1/admin/status-rules/${r.id}`);
    if (res) { data = res; draw(keep); }
  } }, icon('fa-solid fa-trash-can'), r.id ? 'Usuń' : 'Anuluj');

  const node = el('div', { class: `glass card sr-card${r.enabled === false ? ' off' : ''}`, dataset: { keep } },
    el('div', { class: 'row' }, el('h3', { class: 'grow', textContent: r.id ? (r.name || r.server) : 'Nowa reguła' }),
      el('label', { class: 'row small' }, el('span', { class: 'switch' }, enabled, el('span')), 'Włączona')),
    el('div', { class: 'sr-grid' }, field('Serwer', server, 'Z subdomenami.'), field('Nazwa u znajomych', name, '„Gra na …”; puste: adres.'), field('Obcinaj z brzegów linii', strip), field('Szablon statusu', template, 'np. {sector} albo {mode} · {sector}')),
    el('div', { class: 'st-field' }, el('span', { textContent: 'Odczyty (źródło, linia, wzorzec)' }), rows,
      el('button', { type: 'button', class: 'sr-add', onclick: () => rows.children.length < 6 && rows.append(extractorRow({ source: 'header', line: 1, pattern: '' })) }, icon('fa-solid fa-plus'), 'Odczyt')),
    field('Tabela nazw (jedna para na linię: z serwera = do pokazania)', map),
    el('h4', { textContent: 'Discord Rich Presence' }),
    el('div', { class: 'sr-grid' }, field('Górna linia (details)', details, '{server}, {detail}, grupy; puste: wersja gry'), field('Dolna linia (state)', state, 'puste: „Na serwerze …”'),
      field('Duży obrazek', largeImage, 'https://… albo klucz zasobu'), field('Tekst dużego obrazka', largeText), field('Mały obrazek', smallImage), field('Tekst małego obrazka', smallText),
      field('Mała ikonka, gdy jest grupa', badgeWhen, 'np. dungeon: tylko wtedy, zamiast małego obrazka'), field('Obrazek tej ikonki', badgeImage, 'https://… albo klucz zasobu'), field('Tekst tej ikonki', badgeText, 'np. Dungeon poz. {dungeon}')),
    el('h4', { textContent: 'Warianty statusu' }),
    el('p', { class: 'muted small', textContent: 'Inny status na czas, np. pracy z paska bossa: wygrywa pierwszy wariant, którego grupa jest odczytana, i to dopiero gdy była widoczna bez przerwy przez podaną liczbę sekund (pasek na chwilę nie zmienia statusu). Starsze mody i launchery pomijają warianty.' }),
    variantRows,
    el('button', { type: 'button', class: 'sr-add', onclick: () => variantRows.children.length < 6 && variantRows.append(variantRow({ hold: 5, keep: 5 })) }, icon('fa-solid fa-plus'), 'Wariant'),
    el('details', { class: 'sr-preview' }, el('summary', { textContent: 'Sprawdź na przykładzie' }), header, footer, bossbar, preview, result),
    el('div', { class: 'row' }, save, el('div', { class: 'grow' }), remove));
  watchUnsaved(node, () => Object.keys(changedFrom(first, read())).length > 0);
  return node;
}
