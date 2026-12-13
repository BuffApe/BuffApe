import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { configHome } from '../commands/port-claims.ts';

/**
 * The reports this person's `ape` tried to send and kept (C9), by product folder, in `ape`'s config
 * folder: the studio retries only these, never a draft and mark merely found in a product.
 */

const FILE = 'reports-waiting.json';
type Waiting = Record<string, string[]>;

const fileOf = (home = configHome()) => join(home, FILE);

function read(home?: string): Waiting {
  try {
    const value = JSON.parse(readFileSync(fileOf(home), 'utf8')) as unknown;
    return value && typeof value === 'object' ? (value as Waiting) : {};
  } catch {
    return {};
  }
}

function write(waiting: Waiting, home?: string): void {
  const file = fileOf(home);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(waiting, null, 2)}\n`);
  renameSync(`${file}.tmp`, file);
}

export const waitingIds = (root: string, home?: string): string[] => {
  const ids = read(home)[resolve(root)];
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
};

export function rememberWaiting(root: string, id: string, home?: string): void {
  const waiting = read(home);
  const ids = new Set(waitingIds(root, home)).add(id);
  write({ ...waiting, [resolve(root)]: [...ids] }, home);
}

export function forgetWaiting(root: string, id: string, home?: string): void {
  const ids = waitingIds(root, home);
  if (!ids.includes(id)) return;
  write({ ...read(home), [resolve(root)]: ids.filter((other) => other !== id) }, home);
}
