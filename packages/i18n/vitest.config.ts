import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  test: {
    maxWorkers,
    coverage: coverage({ lines: 95, branches: 89, functions: 92, statements: 95 }),
  },
});
