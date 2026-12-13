import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  test: {
    maxWorkers,
    coverage: coverage({ lines: 100, branches: 100, functions: 100, statements: 100 }),
  },
});
