import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

const packageCoverage = coverage({ lines: 77, branches: 69, functions: 77, statements: 77 });

export default defineConfig({
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  test: {
    maxWorkers,
    // create and `ape dev` keep claimed port blocks in the user's config folder: never the real one.
    env: { APE_CONFIG_HOME: join(tmpdir(), `buffcore-cli-tests-${process.pid}`) },
    // Tests never depend on this computer's free memory (the snapshot's memory floor).
    setupFiles: ['./src/test/min-free-memory-setup.ts', './src/test/port-claims-setup.ts'],
    // The studio page is bundled once per run; test files that serve it replay that build.
    globalSetup: ['./src/test/studio-page-setup.ts'],
    // The product template's tests run in a product (`ape create`), not here.
    // Throwaway products live in dot folders beside src to resolve the workspace's packages.
    // No real CLI test lives there; a folder Windows can't delete must never be collected.
    exclude: [...configDefaults.exclude, 'templates/**', '.*/**'],
    coverage: {
      ...packageCoverage,
      thresholds: {
        ...packageCoverage.thresholds,
        'src/commands/prototype/resolve-versions.ts': {
          lines: 100,
          branches: 100,
          functions: 100,
          statements: 100,
        },
        'src/commands/prototype/milestone-versions.ts': {
          lines: 97,
          branches: 94,
          functions: 100,
          statements: 96,
        },
      },
    },
  },
});
