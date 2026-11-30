import type { CoverageOptions } from 'vitest/node';

/** Database-backed test packages use at most two file workers each. */
export const maxWorkers = 2;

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
