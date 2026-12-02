import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';

type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The file is not one the studio may write: not JSON, not an object, or unreadable. */
export class SettingsRefusal extends Error {
  constructor() {
    super('settings');
  }
}

async function readSettings(file: string): Promise<Json> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw new SettingsRefusal();
  }
  try {
    const value: unknown = JSON.parse(text);
    if (isObject(value)) return value;
  } catch {
    // Not JSON: never overwritten.
  }
  throw new SettingsRefusal();
}

/** A scanner or an editor can hold the file for a moment on Windows: a few short tries. */
async function replace(temporary: string, file: string): Promise<void> {
  for (let n = 1; ; n++) {
    try {
      return await fs.rename(temporary, file);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (n >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) {
        await fs.rm(temporary, { force: true });
        throw error;
      }
      await new Promise((done) => setTimeout(done, 20 * n));
    }
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** `<product>/.claude/settings.local.json`, the product's own settings that git never shares. */
export const localSettingsFile = (product: string) =>
  join(product, '.claude', 'settings.local.json');

/**
 * One change to the product's local settings, one at a time: made when missing, every other
 * setting kept, written whole or not at all. `change` returns the next settings, or nothing to
 * leave the file as it is. Resolves whether the file was written.
 */
export function updateLocalSettings(
  product: string,
  change: (settings: Json) => Json | undefined,
): Promise<boolean> {
  const next = queue.then(async () => {
    const file = localSettingsFile(product);
    const settings = change(await readSettings(file));
    if (!settings) return false;
    await fs.mkdir(join(product, '.claude'), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, { flag: 'wx' });
    await replace(temporary, file);
    return true;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** Reads the local settings for a launch; a missing or damaged file is empty. */
export async function readLocalSettings(product: string): Promise<Json> {
  return readSettings(localSettingsFile(product)).catch(() => ({}));
}
