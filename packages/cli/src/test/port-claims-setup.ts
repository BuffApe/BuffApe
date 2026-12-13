import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';

/**
 * The config folder no test may leave: a test that clears every `APE_*` variable (`ape dev`'s
 * tests do) still lands here, never in the person's real `%APPDATA%\buffcore` or `~/.config`.
 */
export const TEST_CONFIG_HOME = join(tmpdir(), `buffcore-cli-tests-${process.pid}`);

// Tests that create products side by side must not see each other's port blocks as claimed, nor
// keep a list anywhere: create and `ape dev` claim nothing here. port-claims.test.ts unmocks it.
vi.mock('../commands/port-claims.ts', async (original) => {
  const actual = await original<typeof import('../commands/port-claims.ts')>();
  return {
    ...actual,
    // Called with no environment, it reads the process's: an unset folder is the tests' own.
    configHome: (env: NodeJS.ProcessEnv = process.env) =>
      env === process.env && !env.APE_CONFIG_HOME ? TEST_CONFIG_HOME : actual.configHome(env),
    machineClaims: { claimed: () => new Set<string>(), claim: async () => {} },
    claimBlock: async () => {},
  };
});
