import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  test: {
    maxWorkers,
    // Each test file creates and drops its own database, and many tests boot a whole app: give setup
    // and tests room when the machine is busy.
    hookTimeout: 60_000,
    testTimeout: 60_000,
    // The app (`app/`) and the admin console run their own tests.
    include: ['src/**/*.test.ts'],
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
    coverage: coverage({ lines: 97, branches: 83, functions: 100, statements: 95 }),
  },
});
