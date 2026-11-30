import type { EntityManager } from '@buffcore/db';
import { Account, AccountMember, User } from '@buffcore/modules/identity';
import type { ModuleManifest } from '@buffcore/server';
import { RESPONDENTS } from './modules/intake/example.ts';

/** Composition-owned demo identities: the intake module never writes identity's tables. */
async function members(em: EntityManager) {
  for (const r of RESPONDENTS) {
    if (await em.count(User, { id: r.userId })) continue;
    em.create(User, {
      id: r.userId,
      name: `Sample ${r.frequency}`,
      email: `${r.userId}@example.test`,
      emailVerified: true,
      locale: 'en',
    });
    em.create(Account, {
      id: r.accountId,
      displayId: `H-${r.accountId.slice(-6)}`,
      kind: 'household',
      defaultLocale: 'en',
    });
    em.create(AccountMember, {
      accountId: r.accountId,
      userId: r.userId,
      role: 'owner',
      isPrimary: true,
    });
  }
  await em.flush();
}

/** Add the product's demo people to identity's seed, before the form's own seed runs. */
export function withIntakeSeeds(modules: ModuleManifest[]): ModuleManifest[] {
  const identity = modules.find((m) => m.key === 'identity');
  const minimal = identity?.seeds?.minimal;
  if (!identity || !minimal) throw new Error('The intake example requires identity seeds');
  identity.seeds = {
    ...identity.seeds,
    minimal: async (em, app) => {
      await minimal(em, app);
      await members(em);
    },
  };
  return modules;
}
