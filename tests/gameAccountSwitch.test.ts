import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { it } from 'node:test';
import { mcLinkBody } from '../src/main/skins';
import { runSource } from './helpers';

/** The bridge's useAccount, cut out of main.ts (a member of an object, so not a piece runSource takes). */
function useAccountOf(scope: Record<string, unknown>): (id: string, game?: string) => Promise<unknown> {
  const main = readFileSync('src/main/main.ts', 'utf8').replace(/\r\n/g, '\n');
  const from = main.indexOf('  useAccount: async (');
  const code = main.slice(from, main.indexOf('\n  },\n', from) + 5);
  return new Function('scope', `with (scope) { return (${stripTypeScriptTypes(`({${code}})`)}).useAccount; }`)(scope);
}

it('an account switched to in the game is the one the server hears of, again once it is proven', async () => {
  const main = { id: 'main', type: 'msa', name: 'Main', uuid: 'uuid-main' };
  const alt = { id: 'alt', type: 'msa', name: 'Alt', uuid: 'uuid-alt' };
  const broken = { id: 'broken', type: 'msa', name: 'Broken', uuid: 'uuid-broken' };
  const linked: string[] = [];
  const running: Record<string, any> = { account: main, accounts: new Set(['main', 'alt', 'broken']) };
  const { linkPlayer } = runSource('src/main/main.ts', ['const linkPlayer = '], {
    running, account: main, mcLinkBody, social: { state: () => ({ user: {} }), call: async (_m: string, _p: string, body: { uuid: string }) => linked.push(body.uuid) },
  }, ['linkPlayer']);
  running.link = linkPlayer;
  const games = new Map([['p', running]]);
  let proven = () => {};
  const useAccount = useAccountOf({
    store: { accounts: [main, alt, broken], settings: {} }, games, gameAccountId: 'main', persist: async () => {}, confirmAccountSwitch: async () => true,
    launchMsa: async (id: string) => { if (id === 'broken') throw new Error('expired'); return alt; },
    signInWithMinecraft: () => new Promise<void>((resolve) => { proven = resolve; }),
  });
  await assert.rejects(useAccount('broken', 'p'));
  linkPlayer();
  await useAccount('alt', 'p');
  assert.deepEqual(linked, ['uuid-main', 'uuid-alt']);
  proven();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(linked, ['uuid-main', 'uuid-alt', 'uuid-alt']);
  // the game closed before the sign-in ended: nobody plays any more
  await useAccount('alt', 'p');
  games.clear();
  proven();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(linked.length, 4);
});
