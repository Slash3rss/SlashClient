import os from 'node:os';
import { httpMessage, netFetch } from './download';
import { t } from '../shared/i18n';

/**
 * The home folder however a log writes it: with either slash or an escaped "\\", in any case, and as an
 * address (file:/C:/Users/Jan%20Kowalski). A folder whose name only starts the same is not it.
 */
function homePattern(home: string): RegExp | undefined {
  const parts = home.split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return undefined;
  const percent = (c: string) => [...Buffer.from(c)].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
  const letter = (c: string) => (/\w/.test(c) ? c : `(?:${c.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}|${percent(c)})`);
  const slash = '(?:[\\\\/]|%5C|%2F)+';
  // a folder right under the root (/root) also ends other paths (/data/root)
  const start = /^[a-z]:/i.test(home) ? '' : (parts.length === 1 ? '(?<![\\p{L}\\p{N}_.-])' : '') + slash;
  return new RegExp(`${start}${parts.map((p) => [...p].map(letter).join('')).join(slash)}(?!\\.?[\\p{L}\\p{N}_-])`, 'giu');
}

/**
 * Removes things a public log shouldn't show: the home folder (it contains the
 * system user name) and anything that looks like a session token.
 */
export function redactLog(text: string, home = os.homedir()): string {
  const pattern = homePattern(home);
  return (pattern ? text.replace(pattern, '~') : text)
    .replace(/(--accessToken\s+)\S+/g, '$1[ukryte]')
    .replace(/\b(eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})\b/g, '[ukryty token]');
}

/** What a bug report says about the game and the computer (the server's BugDetails). */
export type BugDetails = Partial<Record<'launcher' | 'game' | 'loader' | 'java' | 'memory' | 'os' | 'cpu' | 'gpu' | 'ram' | 'screen', string>> & { mods?: string[] };

/**
 * Leaves the log and the details on the server until the player has signed in on the site and written the
 * report; gives the draft's id. '' when the server keeps none (older, or reports switched off): the report
 * then opens with the log alone, as before.
 */
export async function sendBugDraft(serverUrl: string, logId: string, details: BugDetails): Promise<string> {
  try {
    const res = await netFetch(`${serverUrl.replace(/\/$/, '')}/v1/bugs/drafts`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ logId, details }),
    });
    return res.ok ? String(((await res.json()) as { id?: string }).id ?? '') : '';
  } catch {
    return '';
  }
}

/** Uploads a log to the SlashClient server (kept 90 days) and returns its page and id. */
export async function shareLog(text: string, serverUrl: string): Promise<{ url: string; id: string }> {
  const base = serverUrl.replace(/\/$/, '');
  const endpoint = `${base}/v1/logs`;
  const res = await netFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: redactLog(text),
  });
  if (!res.ok) throw new Error(res.status === 413 ? t('Log jest za duży (do 4 MB).') : httpMessage(res.status, endpoint));
  const body = (await res.json()) as { id?: string; url?: string; error?: string };
  if (!body.id || !body.url) throw new Error(t('Nie udało się udostępnić logu: {0}', body.error ?? '?'));
  return { url: base + body.url, id: body.id };
}
