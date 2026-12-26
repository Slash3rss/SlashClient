import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { t } from '../shared/i18n';
import { USER_AGENT } from '../shared/version';
import { throttleStream } from './rateLimit';

export interface DownloadTask {
  url: string;
  dest: string;
  sha1?: string;
  size?: number;
  executable?: boolean;
}

export interface ByteStats {
  /** Bytes finished so far, including files that were already on disk. */
  bytes: number;
  /** Sum of all known file sizes; 0 when sizes are unknown. */
  totalBytes: number;
  /** Network download speed in bytes per second (averaged over the last few seconds). */
  speed: number;
}

export type ProgressFn = (done: number, total: number, stats: ByteStats) => void;


const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Explains why a request never got an answer (no internet, DNS, timeout…), naming the server. */
function networkMessage(err: unknown, url: string): string {
  const e = err as { cause?: { code?: string }; code?: string; name?: string };
  const code = e?.cause?.code ?? e?.code ?? '';
  const host = hostOf(url);
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError' || /TIMEOUT|ETIMEDOUT/.test(code)) return t('Serwer {0} nie odpowiada. Spróbuj ponownie za chwilę.', host);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return t('Brak połączenia z internetem (nie można znaleźć {0}).', host);
  if (code === 'ECONNREFUSED') return t('Serwer {0} odrzucił połączenie.', host);
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET' || code === 'EPIPE') return t('Połączenie z {0} zostało przerwane. Spróbuj ponownie.', host);
  if (/CERT|SSL|TLS/.test(code)) return t('Nie udało się bezpiecznie połączyć z {0}.', host);
  return t('Nie udało się połączyć z {0}. Sprawdź połączenie z internetem.', host);
}

/** Turns an HTTP error status into a short, readable message. */
export function httpMessage(status: number, url: string): string {
  const host = hostOf(url);
  if (status === 404) return t('Nie znaleziono zasobu na {0} (404).', host);
  if (status === 401 || status === 403) return t('Brak dostępu do {0} ({1}).', host, status);
  if (status === 429) return t('Za dużo zapytań do {0}. Spróbuj ponownie za chwilę.', host);
  if (status >= 500) return t('Serwer {0} ma chwilowe problemy ({1}). Spróbuj ponownie później.', host, status);
  return t('Serwer {0} zwrócił błąd {1}.', host, status);
}

/**
 * fetch() with readable errors: network failures ("fetch failed") become a
 * message that says what went wrong and which server it was. HTTP errors are left to the caller.
 */
export async function netFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...init?.headers } });
  } catch (err) {
    throw new Error(networkMessage(err, url), { cause: err });
  }
}

/** How long a big download may go without any data before it is given up (and can be tried again). */
export const STALL_MS = 60_000;

/**
 * A big file (an update): its answer, and its body as chunks. A connection that stops sending would
 * otherwise wait for ever (the progress stuck at one number): after `stallMs` without data, both
 * waiting for the answer and between chunks, it is cut and an error says so.
 */
export async function fetchWatched(url: string, stallMs = STALL_MS): Promise<{ res: Response; chunks: AsyncIterable<Uint8Array> }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stalled = false;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      controller.abort();
    }, stallMs);
  };
  const stalledError = () => new Error(t('Pobieranie stanęło: przez {0} s nie przyszły żadne dane. Spróbuj ponownie.', Math.round(stallMs / 1000)));
  arm();
  let res: Response;
  try {
    res = await netFetch(url, { signal: controller.signal });
  } catch (err) {
    clearTimeout(timer);
    throw stalled ? stalledError() : err;
  }
  async function* chunks(): AsyncGenerator<Uint8Array> {
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        // whoever takes the data may hold it back (the speed limit): that is not the connection standing still
        clearTimeout(timer);
        yield chunk;
        arm();
      }
    } catch (err) {
      throw stalled ? stalledError() : err;
    } finally {
      clearTimeout(timer);
    }
  }
  if (!res.ok || !res.body) clearTimeout(timer);
  return { res, chunks: chunks() };
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await netFetch(url, init);
  if (!res.ok) {
    // the response body helps when debugging, but isn't something to show the player
    console.error(`HTTP ${res.status} ${url}: ${(await res.text().catch(() => '')).slice(0, 300)}`);
    throw new Error(httpMessage(res.status, url));
  }
  return (await res.json()) as T;
}

export async function sha1File(file: string): Promise<string> {
  const hash = createHash('sha1');
  const handle = await fs.open(file, 'r');
  try {
    for await (const chunk of handle.createReadStream()) hash.update(chunk);
  } finally {
    await handle.close();
  }
  return hash.digest('hex');
}

/**
 * Whether the file on disk already matches the task. Size is checked first; the
 * sha1 is only computed when `verifyHash` is set, since hashing thousands of
 * asset files on every launch is slow.
 */
async function isValid(task: DownloadTask, verifyHash: boolean): Promise<boolean> {
  try {
    const stat = await fs.stat(task.dest);
    if (task.size !== undefined && stat.size !== task.size) return false;
    if (verifyHash && task.sha1) return (await sha1File(task.dest)) === task.sha1;
    return true;
  } catch {
    return false;
  }
}

/** One file, tried up to 3 times; no more tries once `gaveUp` says another file has failed for good. */
async function downloadOne(task: DownloadTask, onBytes: (n: number) => void, stallMs: number, gaveUp: () => boolean): Promise<void> {
  await fs.mkdir(path.dirname(task.dest), { recursive: true });
  // Unique temp name, so two launches downloading the same file never clash.
  const tmp = `${task.dest}.${process.pid}-${Math.random().toString(36).slice(2)}.part`;
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let received = 0;
    try {
      const { res, chunks } = await fetchWatched(task.url, stallMs);
      if (!res.ok || !res.body) throw new Error(httpMessage(res.status, task.url));
      const hash = createHash('sha1');
      const body = Readable.from(chunks);
      body.on('data', (chunk: Buffer) => {
        hash.update(chunk);
        received += chunk.length;
        onBytes(chunk.length);
      });
      // the speed limit from Settings holds chunks back, which pauses the response too
      await pipeline(body, throttleStream(), createWriteStream(tmp));
      const digest = hash.digest('hex');
      if (task.sha1 && digest !== task.sha1) throw new Error(t('zła suma SHA1 ({0} ≠ {1})', digest, task.sha1));
      await fs.rename(tmp, task.dest);
      if (task.executable && process.platform !== 'win32') await fs.chmod(task.dest, 0o755);
      return;
    } catch (err) {
      lastError = err;
      // Bytes of a failed attempt don't count towards progress.
      onBytes(-received);
      await fs.rm(tmp, { force: true });
      if (gaveUp()) break;
    }
  }
  throw new Error(t('Nie udało się pobrać pliku {0}. {1}', path.basename(task.dest), (lastError as Error)?.message ?? String(lastError)));
}

/** Sliding-window speed meter: bytes per second over the last `windowMs`. */
class SpeedMeter {
  private samples: { t: number; bytes: number }[] = [];
  private total = 0;
  constructor(private windowMs = 3000) {}
  add(n: number) {
    this.total += n;
  }
  get speed(): number {
    const now = Date.now();
    this.samples.push({ t: now, bytes: this.total });
    while (this.samples.length > 1 && now - this.samples[0].t > this.windowMs) this.samples.shift();
    const first = this.samples[0];
    const elapsed = (now - first.t) / 1000;
    return elapsed > 0.2 ? Math.max(0, (this.total - first.bytes) / elapsed) : 0;
  }
}

/** Downloads every task that is missing or invalid, `concurrency` at a time. */
export async function downloadAll(
  tasks: DownloadTask[],
  onProgress?: ProgressFn,
  { concurrency = 16, verifyHash = false, stallMs = STALL_MS } = {},
): Promise<void> {
  // Several tasks may point at the same file (e.g. duplicate asset hashes).
  const unique = [...new Map(tasks.map((t) => [t.dest, t])).values()];
  const totalBytes = unique.reduce((sum, t) => sum + (t.size ?? 0), 0);
  const meter = new SpeedMeter();
  let bytes = 0;
  let done = 0;
  let next = 0;
  let lastEmit = 0;

  // Throttled to ~10 updates per second so the UI isn't flooded with IPC messages.
  const emit = (force = false) => {
    const now = Date.now();
    if (!onProgress || (!force && now - lastEmit < 100)) return;
    lastEmit = now;
    onProgress(done, unique.length, { bytes, totalBytes, speed: meter.speed });
  };

  emit(true);
  const ticker = setInterval(() => emit(), 250);
  let failed: { err: unknown } | undefined;
  const worker = async () => {
    while (next < unique.length) {
      const task = unique[next++];
      if (await isValid(task, verifyHash)) {
        bytes += task.size ?? 0;
      } else {
        let fileBytes = 0;
        await downloadOne(task, (n) => {
          fileBytes += n;
          bytes += n;
          meter.add(n);
          emit();
        }, stallMs, () => !!failed);
        // Correct for a size missing from the manifest or a server-side mismatch.
        bytes += (task.size ?? fileBytes) - fileBytes;
      }
      done++;
      emit();
    }
  };
  // after a failure no more files are started, and the ones under way end before the caller hears of it:
  // it may put the old mods back or delete the folder, and nothing may be written there after that
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, () => worker().catch((err) => {
    next = unique.length;
    failed ??= { err };
  })));
  clearInterval(ticker);
  if (failed) throw failed.err;
  emit(true);
}
