import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * The values of a product's env files, read only so the cleaner can mask them (C9): they never enter
 * a report. Files: `.env`, `.env.*` (not `.example`) and `.envrc`, at the root, in each app's or
 * package's root, and in a `config/` folder beside each. Links are never followed.
 */

const ENV_FILE = /^\.env(?:\..+|rc)?$/;
const GROUPS = ['apps', 'packages'];

/**
 * Shorter values are left alone: a 5-character value (`admin`, `3000`, `true`) would mask ordinary
 * words everywhere, and such a value is no secret worth hiding.
 */
const MIN_VALUE = 6;

const isLink = (path: string) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return true;
  }
};

const children = (dir: string) => {
  if (isLink(dir)) return [];
  try {
    return readdirSync(dir).map((name) => join(dir, name));
  } catch {
    return [];
  }
};

function envFolders(root: string): string[] {
  const roots = [root, ...GROUPS.flatMap((group) => children(join(root, group)))];
  return roots.flatMap((folder) => [folder, join(folder, 'config')]);
}

/** Each value, each line of a multi-line one, and the forms a log or a link shows them in. */
function forms(value: string): string[] {
  const lines = value.split(/\r?\n/).map((line) => line.trim());
  return [value.trim(), ...lines]
    .filter((v) => v.length >= MIN_VALUE && !/^(?:true|false)$/i.test(v))
    .flatMap((v) => [v, JSON.stringify(v).slice(1, -1), encodeURIComponent(v)]);
}

export function envValues(root: string): string[] {
  if (!existsSync(root)) return [];
  const values = new Set<string>();
  for (const folder of envFolders(root))
    for (const file of children(folder)) {
      const name = file.slice(folder.length + 1);
      if (!ENV_FILE.test(name) || name.endsWith('.example') || isLink(file)) continue;
      try {
        for (const value of Object.values(parseEnv(readFileSync(file, 'utf8'))))
          for (const form of forms(value ?? '')) values.add(form);
      } catch {}
    }
  // The longest first, so a value inside another is not left half masked.
  return [...values].sort((a, b) => b.length - a.length);
}
