import { readFileSync } from 'node:fs';

/**
 * The release this code is: this package's own version (all `@buffcore/*` packages share one), read
 * from `package.json` beside `src` or `dist`, so a release can't report another number.
 */
export const BUFFCORE_VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

const COMPARATOR = /^(>=|<=|>|<|=)?(\d+)\.(\d+)\.(\d+)$/;

const numberOf = (major: string, minor: string, patch: string) =>
  (Number(major) * 1000 + Number(minor)) * 1000 + Number(patch);

/**
 * Whether `version` is in `range`: comparators separated by spaces, all of which must hold, e.g.
 * `>=0.7.0 <0.8.0`. A bare version is a minimum (`0.5.0` is `>=0.5.0`), so packages that named
 * one before ranges existed keep running. A prerelease (`0.7.3-stranger.…`) counts as its release.
 * Throws on anything else, naming it.
 */
export function inRange(version: string, range: string): boolean {
  const [, , ...at] = COMPARATOR.exec(version.replace(/-.*/, '')) ?? [];
  const current = numberOf(at[0] ?? '0', at[1] ?? '0', at[2] ?? '0');
  return range
    .trim()
    .split(/\s+/)
    .every((part) => {
      const match = COMPARATOR.exec(part);
      if (!match) throw new Error(`"${range}" isn't a version range, e.g. ">=0.7.0 <0.8.0"`);
      const [, op = '>=', major = '0', minor = '0', patch = '0'] = match;
      const wanted = numberOf(major, minor, patch);
      if (op === '>=') return current >= wanted;
      if (op === '>') return current > wanted;
      if (op === '<=') return current <= wanted;
      if (op === '<') return current < wanted;
      return current === wanted;
    });
}
