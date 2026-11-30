import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  test: {
    maxWorkers,
    environment: 'jsdom',
    // The studio's container tests render whole pages; under a full run's load they take seconds.
    hookTimeout: 30_000,
    testTimeout: 30_000,
    setupFiles: ['./src/test/setup.ts'],
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
    coverage: coverage({ lines: 95, branches: 89, functions: 90, statements: 94 }),
  },
});
