// The coverage floors in the merge's hold: a floor may rise without a person (AGENTS.md: when
// coverage rises, raise them in the same commit), so `vitest.config.ts` isn't protected; a floor
// that falls, or goes, waits for one.
import { spawnSync } from 'node:child_process';

const CONFIG = /(^|\/)vitest\.config\.m?ts$/;
// shortcut: reads the numbers as BuffCore and `ape create` write them (`lines: 77` in the file);
// a config that computes its floors needs the floors moved to a plain object first.
const FLOOR = /\b(lines|branches|functions|statements)\s*:\s*(\d+(?:\.\d+)?)/g;

/** Each floor a file sets (the lowest, when it sets one more than once). */
export function floorsOf(text: string): Map<string, number> {
  const floors = new Map<string, number>();
  for (const [, name, value] of text.matchAll(FLOOR))
    floors.set(name as string, Math.min(Number(value), floors.get(name as string) ?? Infinity));
  return floors;
}

/** What falls between two versions of a config: `lines 77 → 70`, or `lines removed`. */
export function fallen(before: string, after: string): string[] {
  const now = floorsOf(after);
  return [...floorsOf(before)].flatMap(([name, was]) => {
    const is = now.get(name);
    if (is === undefined) return [`${name} removed`];
    return is < was ? [`${name} ${was} → ${is}`] : [];
  });
}

/**
 * The changed configs whose floors fall, as `path: lines 77 → 70`: since `base`'s merge base, or,
 * without one, what is staged (a merge waiting for its commit) against HEAD, the branch it lands on.
 */
export function loweredFloors(repo: string, changed: readonly string[], base?: string): string[] {
  const git = (...args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  const from = base ? git('merge-base', base, 'HEAD').stdout.trim() : 'HEAD';
  const to = base ? 'HEAD' : '';
  const show = (rev: string, path: string) => {
    const result = git('show', `${rev}:${path}`);
    return result.status === 0 ? result.stdout : '';
  };
  return changed
    .filter((path) => CONFIG.test(path))
    .flatMap((path) => {
      const falls = fallen(show(from, path), show(to, path));
      return falls.length ? [`${path}: ${falls.join(', ')}`] : [];
    });
}
