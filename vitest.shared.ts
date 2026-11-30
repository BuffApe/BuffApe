import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { CoverageOptions } from 'vitest/node';

/**
 * Vitest locks a package's coverage folder with a file in the system's temp folder that names its
 * process. A run that was killed leaves it behind, and when that process number is taken again
 * (Windows reuses them; a container keeps its dead children), every later run refuses to start.
 * One checkout runs one test run at a time (turbo), so a lock found at start is stale: remove it.
 */
function removeStaleCoverageLock(): void {
  const folder = resolve('coverage');
  for (const path of new Set([folder, folder.replaceAll('\\', '/')])) {
    const hash = createHash('sha256').update(path).digest('hex').slice(0, 16);
    rmSync(join(tmpdir(), `vitest-coverage-${hash}.lock`), { force: true });
  }
}

/**
 * Test workers for one package: at most 4, or `VITEST_MAX_WORKERS`. Turbo runs up to ten packages
 * at once, and Vitest's default of one worker per thread started hundreds of workers on a
 * 32-thread machine, each opening its own Postgres and Redis connections.
 */
export const maxWorkers = Number(process.env.VITEST_MAX_WORKERS) || 4;

/** The coverage a package must keep, in percent. */
export interface Floors {
  lines: number;
  branches: number;
  functions: number;
  statements: number;
}

/**
 * Test coverage for one package (docs/TESTING.md): how much of `src` its tests run, leaving out
 * tests, test helpers (and `@buffcore/ui`'s view-test preset, `vitest/`), string catalogs and
 * migrations (generated). Index files that only re-export count nothing, so they need no rule. A
 * run fails when coverage falls below the floors.
 */
export function coverage(floors: Floors): CoverageOptions {
  removeStaleCoverageLock();
  return {
    provider: 'v8',
    include: ['src/**/*.{ts,tsx}'],
    exclude: [
      '**/*.test.{ts,tsx}',
      '**/test/**',
      '**/testing.ts',
      '**/vitest/**',
      '**/{i18n,locales}/**',
      '**/*.en.ts',
      '**/migrations/**',
    ],
    reporter: ['text-summary', 'json-summary'],
    thresholds: floors,
  };
}
