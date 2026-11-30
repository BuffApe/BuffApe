import type { EntityManager } from '@mikro-orm/postgresql';

/**
 * Seed scenarios are deterministic and named. Each module contributes its part of a scenario
 * by name; the parts run in module order (BuffCore's first). Every seeded person is synthetic.
 */
/** A module's part of a scenario. `context` is what the caller passes (the server passes the app). */
export type Seed<C = unknown> = (em: EntityManager, context: C) => Promise<void>;

export interface SeedSet {
  module: string;
  seeds: Readonly<Partial<Record<string, Seed<never>>>>;
}

export async function runSeeds<C>(
  em: EntityManager,
  scenario: string,
  sets: readonly SeedSet[],
  context?: C,
): Promise<string[]> {
  const parts = sets.filter((s) => s.seeds[scenario]);
  if (parts.length === 0) throw new Error(`No module seeds the scenario "${scenario}"`);
  await em.transactional(async (tx) => {
    for (const set of parts) {
      await (set.seeds[scenario] as Seed<C> | undefined)?.(tx, context as C);
      await tx.flush();
    }
  });
  return parts.map((s) => s.module);
}
