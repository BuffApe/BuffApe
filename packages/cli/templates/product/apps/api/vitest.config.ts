import { defineConfig } from 'vitest/config';
import { coverage, databaseWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  test: {
    maxWorkers: databaseWorkers,
    // Booting and closing a test app can take longer on a busy machine.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
    coverage: coverage({ lines: 0, branches: 0, functions: 0, statements: 0 }),
  },
});
