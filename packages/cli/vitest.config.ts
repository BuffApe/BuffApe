import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';
import { coverage, maxWorkers } from '../../vitest.shared.ts';

const packageCoverage = coverage({ lines: 77, branches: 69, functions: 77, statements: 77 });

export default defineConfig({
  // Floors (docs/TESTING.md): when coverage rises, raise them in the same commit.
  test: {
    maxWorkers,
    env: {
      // create and `ape dev` keep claimed port blocks in the user's config folder: never the real one.
      APE_CONFIG_HOME: join(tmpdir(), `buffcore-cli-tests-${process.pid}`),
      // The version check never asks a real registry; its tests pass their own environment.
      APE_UPDATE_CHECK: '0',
      // Git never climbs out of a fixture under `.ape` into this checkout: a fixture that lost its
      // `.git` fails there instead of committing on the checkout's own branch. safe-git drops every
      // inherited GIT_* setting, so this fences the tests' and the code's plain git calls only.
      GIT_CEILING_DIRECTORIES: fileURLToPath(new URL('./.ape', import.meta.url)),
    },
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
