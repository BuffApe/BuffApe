import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUFFCORE_VERSION, inRange } from './version.ts';

const packages = new URL('../../', import.meta.url);

/** `requires.buffcore` of each package in this repository that declares one in `src/server.ts`. */
const ranges = readdirSync(packages).flatMap((name) => {
  let text: string;
  try {
    text = readFileSync(new URL(`${name}/src/server.ts`, packages), 'utf8');
  } catch {
    return [];
  }
  const range = /requires:\s*{\s*buffcore:\s*'([^']+)'/.exec(text)?.[1];
  return range ? [{ name, range }] : [];
});

describe('the release version', () => {
  it("is this package's, so a release can't report another number", () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(BUFFCORE_VERSION).toBe(pkg.version);
    expect(BUFFCORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('is in the range of every extension BuffCore ships, so the next minor moves them too', () => {
    expect(ranges.map((r) => r.name)).toEqual(
      expect.arrayContaining(['feedback', 'payments', 'waitlist']),
    );
    const outside = ranges.filter((r) => !inRange(BUFFCORE_VERSION, r.range));
    expect(outside).toEqual([]);
  });
});
