import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  test: {
    maxWorkers,
    hookTimeout: 60_000,
    testTimeout: 60_000,
    coverage: coverage({ lines: 98, branches: 95, functions: 97, statements: 98 }),
  },
});
