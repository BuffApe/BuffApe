import { vi } from 'vitest';

// Tests that create products side by side must not see each other's port blocks as claimed, nor
// keep a list anywhere: create and `ape dev` claim nothing here. port-claims.test.ts unmocks it.
vi.mock('../commands/port-claims.ts', async (original) => {
  const actual = await original<typeof import('../commands/port-claims.ts')>();
  return {
    ...actual,
    machineClaims: { claimed: () => new Set<string>(), claim: async () => {} },
    claimBlock: async () => {},
  };
});
