import { defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

export default defineConfig({
  test: {
    maxWorkers,
    // Several agents share the local RustFS: give requests room when the machine is busy.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
    coverage: coverage({ lines: 100, branches: 94, functions: 100, statements: 100 }),
  },
});
