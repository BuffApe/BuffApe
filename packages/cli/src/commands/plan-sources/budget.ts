// One addition's budget against plan/sources/'s caps: what the folder already holds plus every
// file the addition brings (loose files, each zip's entries, Word's Markdown copies), charged one
// by one before its bytes exist, so a refused addition never unpacks more than the cap. Bytes:
// every charge adds, even one that will replace a file already there, so never more than the cap
// is held. Files: the count is what the folder will hold, so a replaced file adds nothing.
import { type Dirent, lstatSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_SOURCE_BYTES, MAX_SOURCE_FILES } from './limits.ts';
import { refuse } from './messages.ts';

const MB = 1024 * 1024;

/** What `plan/sources/` already holds: how many files and how many bytes. */
function existing(dir: string): { count: number; total: number } {
  const held = { count: 0, total: 0 };
  const walk = (folder: string) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else {
        held.count++;
        held.total += lstatSync(path).size;
      }
    }
  };
  walk(dir);
  return held;
}

export class Budget {
  #count: number;
  #total: number;
  readonly #dir: string;
  constructor(dir: string) {
    const held = existing(dir);
    this.#dir = dir;
    this.#count = held.count;
    this.#total = held.total;
  }
  /** Count one file of `size` bytes at `path` (a new one, or one replacing a file), or refuse naming the cap. */
  charge(path: string, size: number): void {
    const count = this.#count + (this.#replaces(path) ? 0 : 1);
    if (count > MAX_SOURCE_FILES)
      throw refuse('planSources.files', { max: MAX_SOURCE_FILES, count });
    const total = this.#total + size;
    if (total > MAX_SOURCE_BYTES)
      throw refuse('planSources.bytes', {
        max: MAX_SOURCE_BYTES / MB,
        size: Math.ceil((total / MB) * 10) / 10,
      });
    this.#count = count;
    this.#total = total;
  }
  #replaces(path: string): boolean {
    try {
      return statSync(join(this.#dir, path)).isFile();
    } catch {
      return false;
    }
  }
}
