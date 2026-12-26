import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { t } from '../shared/i18n';
import { writeAtomic } from './sync';

/**
 * Share codes of SlashClient HUD settings, the same format the mod uses (ShareCode.java):
 * "SCHUD1:" + base64url (no padding) of the raw-deflated JSON.
 */

const PREFIX = 'SCHUD1:';
/** The biggest number the game's settings hold (a Java float): a bigger one is read there as infinity, and the game could not save again. */
const MAX_NUMBER = 3.4028234e38;

export function encodeHud(json: string): string {
  return PREFIX + zlib.deflateRawSync(Buffer.from(json, 'utf8'), { level: 9 }).toString('base64url');
}

/** The settings JSON in a code; throws with a message for the player when it is not one. */
export function decodeHud(code: string): Record<string, unknown> {
  const s = code.trim();
  if (!s.startsWith(PREFIX)) throw new Error(t('To nie jest kod ustawień SlashClient.'));
  let json: unknown;
  try {
    // a real code is a few kB; the limit keeps a crafted one from filling memory
    json = JSON.parse(zlib.inflateRawSync(Buffer.from(s.slice(PREFIX.length), 'base64url'), { maxOutputLength: 256 * 1024 }).toString('utf8'), (_key, value: unknown) => {
      if (typeof value === 'number' && Math.abs(value) > MAX_NUMBER) throw new Error('number');
      return value;
    });
  } catch {
    throw new Error(t('Kod ustawień SlashClient jest uszkodzony.'));
  }
  if (!json || typeof json !== 'object' || typeof (json as { modules?: unknown }).modules !== 'object') throw new Error(t('Kod ustawień SlashClient jest uszkodzony.'));
  return json as Record<string, unknown>;
}

const file = (gameDir: string) => path.join(gameDir, 'config', 'slashclient-hud.json');

export async function exportHud(gameDir: string): Promise<string> {
  const json = await fs.readFile(file(gameDir), 'utf8').catch(() => {
    throw new Error(t('Ten profil nie ma jeszcze ustawień HUD. Uruchom w nim grę z HUD albo wklej kod.'));
  });
  // re-serialised compactly, so the code stays short
  return encodeHud(JSON.stringify(JSON.parse(json)));
}

/** The helpers servers may ban for, and whether the player has read that warning (HudConfig.pasteFrom in the mod). */
const OWN = ['assistWarned', 'autoClicker', 'autoTool', 'autoRefill'];

export async function importHud(gameDir: string, code: string): Promise<void> {
  const settings = decodeHud(code);
  // somebody else's code must not switch them on without the warning: they stay as this profile has them
  const own = await fs.readFile(file(gameDir), 'utf8').then((json) => JSON.parse(json) as Record<string, unknown> | null).catch(() => null);
  for (const key of OWN) {
    if (own?.[key] === undefined) delete settings[key];
    else settings[key] = own[key];
  }
  await writeAtomic(file(gameDir), JSON.stringify(settings, null, 2));
}
