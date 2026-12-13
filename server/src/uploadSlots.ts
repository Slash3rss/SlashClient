import type http from 'node:http';

/**
 * Uploads of one account being read right now: each is held in memory whole until it is checked, so an account
 * sending many at once could fill the server's memory. Past `max` the upload is turned away (429 'rate_limited',
 * which every launcher and the page already explain as "wait a moment") before a byte of it is read.
 */
export function uploadSlots(max: number | (() => number), fail: (status: number, code: string) => never) {
  const reading = new Map<string, number>();
  return async <T>(owner: string, req: http.IncomingMessage, read: () => Promise<T>): Promise<T> => {
    const n = reading.get(owner) ?? 0;
    if (n >= (typeof max === 'function' ? max() : max)) {
      req.resume();
      fail(429, 'rate_limited');
    }
    reading.set(owner, n + 1);
    try {
      return await read();
    } finally {
      const left = (reading.get(owner) ?? 1) - 1;
      if (left > 0) reading.set(owner, left);
      else reading.delete(owner);
    }
  };
}

export type UploadSlot = ReturnType<typeof uploadSlots>;
