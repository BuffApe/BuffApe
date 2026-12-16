import { defineConfig, mergeConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../../vitest.shared.ts';
import vite from './vite.config.ts';

export default mergeConfig(
  vite,
  defineConfig({
    // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
    test: {
      maxWorkers,
      // Rendering whole studio scenes takes seconds on a shared two-core CI runner.
      testTimeout: 30_000,
      coverage: coverage({ lines: 0, branches: 0, functions: 0, statements: 0 }),
    },
  }),
);
