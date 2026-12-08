import { availableParallelism, totalmem } from 'node:os';
import type { CoverageOptions } from 'vitest/node';

const GiB = 1024 ** 3;

/**
 * How many file workers one test task gets, from the box's memory: what is left after 2 GiB for
 * the system, at 3 GiB a worker (room for heavy suites), shared by the `tasks` test tasks Turbo
 * runs at once (the root `test` script's `--concurrency=2`), between 1 and one less than the
 * cores. A positive whole `VITEST_MAX_WORKERS` wins. A VM with dynamic memory (such as Hyper-V's
 * balloon) reports only the memory assigned right now (2.5 GB idle on an 8 GB-maximum box), so it
 * may get fewer workers than it could hold; never fewer than 1, which keeps it safe.
 */
export function testWorkers(
  memory = totalmem(),
  cores = availableParallelism(),
  tasks = 2,
): number {
  const set = Number(process.env.VITEST_MAX_WORKERS);
  if (Number.isInteger(set) && set > 0) return set;
  const fits = Math.floor((memory / GiB - 2) / (3 * tasks));
  return Math.max(1, Math.min(fits, cores - 1));
}

/** File workers for each view test package (the admin's and the app's). */
export const maxWorkers = testWorkers();

/**
 * Each test file opens its own connections and Postgres allows 100, so
 * database tests use at most 2 workers per task.
 */
export const databaseWorkers = Math.min(testWorkers(), 2);

/** The coverage a package must keep, in percent. */
export interface Floors {
  lines: number;
  branches: number;
  functions: number;
  statements: number;
}

/**
 * Test coverage for one package (docs/TESTING.md): how much of `src` its tests run, leaving out
 * tests, test helpers, string catalogs and migrations (generated). Index files that only
 * re-export count nothing, so they need no rule. A run fails when coverage falls below the floors.
 */
export function coverage(floors: Floors): CoverageOptions {
  return {
    provider: 'v8',
    include: ['src/**/*.{ts,tsx}'],
    exclude: [
      '**/*.test.{ts,tsx}',
      '**/test/**',
      '**/testing.ts',
      '**/{i18n,locales}/**',
      '**/*.en.ts',
      '**/migrations/**',
    ],
    reporter: ['text-summary', 'json-summary'],
    thresholds: floors,
  };
}
