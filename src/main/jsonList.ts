import fs from 'node:fs/promises';
import { brokenName } from './store';

/** Locked for a moment (an antivirus, another program): worth reading again. */
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** The file's text, or undefined when there is none; one that stays locked for about 3 seconds is an error, never "no file". */
async function textOf(file: string): Promise<string | undefined> {
  for (let i = 0; ; i++) {
    try {
      return await fs.readFile(file, 'utf8');
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (code === 'ENOENT') return undefined;
      if (i >= 10 || !BUSY.has(code)) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

function listIn(text: string): unknown[] | undefined {
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) ? list : undefined;
  } catch {
    return undefined;
  }
}

/** A list the launcher keeps in a JSON file: empty when there is no file or it is damaged. */
export async function readJsonList<T>(file: string): Promise<T[]> {
  return (listIn((await textOf(file)) ?? '[]') ?? []) as T[];
}

/**
 * Called before a list is saved: a damaged file (cut short by a power loss) read as empty, so the save would
 * wipe what the player had in it. A copy stays next to it as "<name>.broken-<time>".
 */
export async function keepDamaged(file: string): Promise<void> {
  const text = await textOf(file);
  if (text !== undefined && !listIn(text)) await fs.copyFile(file, brokenName(file));
}
