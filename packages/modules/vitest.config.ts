import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  test: {
    maxWorkers,
    // Each test file creates and drops its own database: give setup room when the machine is busy.
    hookTimeout: 60_000,
    testTimeout: 60_000,
    coverage: coverage({ lines: 97, branches: 88, functions: 96, statements: 95 }),
  },
});
