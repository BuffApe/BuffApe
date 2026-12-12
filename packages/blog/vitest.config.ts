import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  test: {
    maxWorkers,
    hookTimeout: 60_000,
    testTimeout: 60_000,
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
    coverage: coverage({ lines: 100, branches: 100, functions: 100, statements: 100 }),
  },
});
