// Prices as an admin types them in the panel (web/price.js): one that cannot be read must never become 0,
// which takes a tier off sale.
import assert from 'node:assert/strict';
import { it } from 'node:test';

const { toMinor } = (await import(new URL('../web/price.js', import.meta.url).href)) as { toMinor(text: string): number };

it('reads prices with a comma or a dot, spaces and the currency', () => {
  const read: [string, number][] = [
    ['', 0], ['  ', 0], ['0', 0], ['15', 1500], ['19,99', 1999], ['19.9', 1990], [' 19,99 zł ', 1999], ['19,99zł', 1999], ['5 €', 500], ['€5', 500],
    ['1 000', 100_000], ['1\u00a0000,50\u00a0zł', 100_050], ['1\u202f000', 100_000], ['10000', 1_000_000], ['1.15', 115],
  ];
  for (const [text, minor] of read) assert.equal(toMinor(text), minor, JSON.stringify(text));
});

it('refuses what is not a price instead of reading it as 0', () => {
  for (const text of ['abc', 'zł', '12,345', '1.000,50', '1 5', '1 0000', '-5', '19,', '5 zł za miesiąc', '1e3', 'NaN']) {
    assert.ok(Number.isNaN(toMinor(text)), JSON.stringify(text));
  }
});
