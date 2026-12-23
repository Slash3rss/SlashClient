import { createHash, randomUUID } from 'node:crypto';
import { fetchJson, httpMessage, netFetch } from './download';
import { secrets, type MicrosoftAccount, type OfflineAccount } from './store';
import { t } from '../shared/i18n';

const MS_AUTHORITY = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';

// ---------- Offline ----------

/** Same UUID the vanilla server assigns in offline mode: UUID.nameUUIDFromBytes("OfflinePlayer:" + name). */
export function offlineUuid(name: string): string {
  const md5 = createHash('md5').update(`OfflinePlayer:${name}`).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30;
  md5[8] = (md5[8] & 0x3f) | 0x80;
  const hex = md5.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createOfflineAccount(name: string): OfflineAccount {
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    throw new Error('Nick musi mieć 3–16 znaków: litery, cyfry lub podkreślnik.');
  }
  return { id: randomUUID(), type: 'offline', name, uuid: offlineUuid(name) };
}

// ---------- Microsoft (device code flow) ----------

export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

interface MsTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

async function postForm<T>(url: string, form: Record<string, string>): Promise<T> {
  const res = await netFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  // an outage answers with a web page instead of JSON
  const body = (await res.json().catch(() => { throw new Error(httpMessage(res.status, url)); })) as T & { error?: string; error_description?: string };
  if (!res.ok) throw Object.assign(new Error(body.error_description ?? body.error ?? httpMessage(res.status, url)), { code: body.error });
  return body;
}

function requireClientId(clientId: string): void {
  if (!clientId) {
    throw new Error('Brak identyfikatora aplikacji Microsoft, logowanie kontem Microsoft jest niedostępne.');
  }
}

export async function startDeviceCode(clientId: string): Promise<DeviceCode> {
  requireClientId(clientId);
  return postForm<DeviceCode>(`${MS_AUTHORITY}/devicecode`, { client_id: clientId, scope: SCOPE });
}

/** Polls until the user finishes signing in in the browser, the code expires, or `signal` aborts. */
export async function pollDeviceCode(clientId: string, code: DeviceCode, signal?: AbortSignal): Promise<MsTokens> {
  let interval = code.interval * 1000;
  const deadline = Date.now() + code.expires_in * 1000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, interval));
    if (signal?.aborted) throw new Error('Logowanie anulowane');
    try {
      return await postForm<MsTokens>(`${MS_AUTHORITY}/token`, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        client_id: clientId,
        device_code: code.device_code,
      });
    } catch (err) {
      const errCode = (err as { code?: string }).code;
      if (errCode === 'authorization_pending') continue;
      if (errCode === 'slow_down') {
        interval += 5000;
        continue;
      }
      throw err;
    }
  }
  throw new Error('Kod logowania wygasł. Spróbuj ponownie.');
}

const XSTS_ERRORS: Record<number, string> = {
  2148916233: 'To konto Microsoft nie ma profilu Xbox. Zaloguj się raz na minecraft.net, aby go utworzyć.',
  2148916235: 'Xbox Live jest niedostępny w Twoim kraju.',
  2148916236: 'Konto wymaga weryfikacji wieku na xbox.com.',
  2148916237: 'Konto wymaga weryfikacji wieku na xbox.com.',
  2148916238: 'Konto dziecka musi zostać dodane do rodziny przez osobę dorosłą.',
};

/** Xbox Live → XSTS → Minecraft services. Returns a ready-to-store account (without id/refresh token). */
async function minecraftLogin(msAccessToken: string): Promise<Omit<MicrosoftAccount, 'id' | 'refreshToken'>> {
  const xbl = await fetchJson<{ Token: string; DisplayClaims: { xui: { uhs: string }[] } }>(
    'https://user.auth.xboxlive.com/user/authenticate',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT',
      }),
    },
  );

  const xstsRes = await netFetch('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    }),
  });
  const xsts = (await xstsRes.json()) as { Token: string; DisplayClaims: { xui: { uhs: string }[] }; XErr?: number };
  if (!xstsRes.ok) throw new Error(XSTS_ERRORS[xsts.XErr ?? 0] ? t(XSTS_ERRORS[xsts.XErr ?? 0]) : t('Błąd XSTS ({0})', xsts.XErr ?? xstsRes.status));

  const mc = await fetchJson<{ access_token: string; expires_in: number }>(
    'https://api.minecraftservices.com/authentication/login_with_xbox',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identityToken: `XBL3.0 x=${xsts.DisplayClaims.xui[0].uhs};${xsts.Token}` }),
    },
  );

  const profileRes = await netFetch('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: `Bearer ${mc.access_token}` },
  });
  if (profileRes.status === 404) throw new Error('To konto nie posiada Minecraft: Java Edition.');
  if (!profileRes.ok) throw new Error(t('Nie udało się pobrać profilu Minecraft (HTTP {0})', profileRes.status));
  const profile = (await profileRes.json()) as { id: string; name: string };

  return {
    type: 'msa',
    name: profile.name,
    uuid: profile.id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'),
    xuid: jwtClaim(mc.access_token, 'xuid') ?? '0',
    accessToken: mc.access_token,
    // Refresh a few minutes early so a token never expires mid-launch.
    expiresAt: Date.now() + (mc.expires_in - 300) * 1000,
  };
}

function jwtClaim(jwt: string, claim: string): string | undefined {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
    return payload[claim] === undefined ? undefined : String(payload[claim]);
  } catch {
    return undefined;
  }
}

export async function completeMicrosoftLogin(tokens: MsTokens, clientId: string): Promise<MicrosoftAccount> {
  const account = await minecraftLogin(tokens.access_token);
  return { id: randomUUID(), ...account, refreshToken: secrets.encrypt(tokens.refresh_token), clientId };
}

/** How long before its end a running game's token is renewed (the HUD asks the launcher through the bridge). */
export const GAME_RENEW_MS = 2 * 60 * 60_000;
/**
 * How much time a token must still have when a game starts (or switches to it), else it is renewed first:
 * a game may stay on one server for hours, where it can't renew it, and the game's own friends list
 * keeps asking Mojang with it (an expired one gets "invalid token" every few minutes).
 */
export const LAUNCH_RENEW_MS = 12 * 60 * 60_000;
/**
 * When that early renewal fails (Microsoft or Mojang down for a moment, a 504), a token with at least this much
 * left still starts the game: the game renews it itself later, and the player is not kept out by an outage.
 */
export const LAUNCH_MIN_MS = 30 * 60_000;
/** A forced renewal (a server said "invalid session") at most this often, so a broken server can't make us hammer Microsoft. */
export const FORCED_RENEW_GAP_MS = 5 * 60_000;

/** Whether a token ending at `expiresAt` has less than `marginMs` left. */
export function needsRefresh(expiresAt: number, now: number, marginMs = 0): boolean {
  return expiresAt - now < marginMs;
}

/**
 * How much time a game's token must still have, else the launcher renews it: two hours normally, or
 * "renew now" when the game was refused by a server (unless that happened a moment ago already).
 */
export type Account = MicrosoftAccount | OfflineAccount;

/**
 * The account a running game plays as, for its session renewal. A game says its own player's UUID (HUD
 * 0.9.68+): with two games on two accounts, each must get its own token, not the last started one's.
 * Older games say nothing and get the account of the last game started, as before. Only accounts in
 * `playing` (what this launcher's games were started with, or switched to with the player's yes) ever
 * come back: any mod can ask the bridge, and the launcher's other accounts are not theirs to take.
 */
export function gameSessionAccount(all: Account[], uuid: string | undefined, lastGameAccountId: string | undefined, playing: ReadonlySet<string>): Account | undefined {
  const accounts = all.filter((a) => playing.has(a.id));
  if (uuid === undefined) return accounts.find((a) => a.id === lastGameAccountId);
  const plain = (u: string) => u.replace(/-/g, '').toLowerCase();
  const wanted = plain(uuid);
  // a Microsoft account first: an offline one may have been made with the same name
  return accounts.find((a) => a.type === 'msa' && plain(a.uuid) === wanted) ?? accounts.find((a) => plain(a.uuid) === wanted);
}

export function gameSessionMargin(force: boolean, lastForcedAt: number | undefined, now: number): number {
  return force && (lastForcedAt === undefined || now - lastForcedAt >= FORCED_RENEW_GAP_MS) ? Infinity : GAME_RENEW_MS;
}

/** Returns the account with a valid Minecraft token (at least `marginMs` left), refreshing it through Microsoft if needed. */
export async function ensureFreshAccount(account: MicrosoftAccount, defaultClientId: string, marginMs = 0): Promise<MicrosoftAccount> {
  if (!needsRefresh(account.expiresAt, Date.now(), marginMs)) return account;
  // one renewal at a time per account: the others wait for it and get the same fresh token
  const running = refreshing.get(account.id);
  if (running) return running;
  const run = refreshAccount(account, defaultClientId).finally(() => refreshing.delete(account.id));
  refreshing.set(account.id, run);
  return run;
}

/**
 * Refreshes going on now, by account: the skin panel, the game's start and the game itself can all ask
 * at once, and they share one renewal instead of each asking Microsoft (which limits sign-ins).
 */
const refreshing = new Map<string, Promise<MicrosoftAccount>>();

/** Microsoft's answers that mean the saved sign-in is over. */
const SIGN_IN_AGAIN = new Set(['invalid_grant', 'interaction_required', 'login_required', 'consent_required']);

async function refreshAccount(account: MicrosoftAccount, defaultClientId: string): Promise<MicrosoftAccount> {
  // a refresh token works only with the app that issued it, even after the launcher's default changes
  const clientId = account.clientId || defaultClientId;
  requireClientId(clientId);
  let refreshToken: string;
  try {
    refreshToken = secrets.decrypt(account.refreshToken);
  } catch {
    // saved under a keychain that is locked now, or by another install of the system
    throw new Error(t('Nie można odczytać zapisanego logowania Microsoft (pęk kluczy systemu jest niedostępny) — zaloguj się ponownie.'));
  }
  const tokens = await postForm<MsTokens>(`${MS_AUTHORITY}/token`, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: refreshToken,
    scope: SCOPE,
  }).catch((err: Error & { code?: string }) => {
    // no internet or an outage says so: signing in again would not help
    if (!SIGN_IN_AGAIN.has(err.code ?? '')) throw err;
    throw new Error(t('Sesja Microsoft wygasła — zaloguj się ponownie. ({0})', err.message));
  });
  const fresh = await minecraftLogin(tokens.access_token);
  return { ...account, ...fresh, refreshToken: secrets.encrypt(tokens.refresh_token), clientId };
}
