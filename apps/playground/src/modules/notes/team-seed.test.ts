import { runSeeds } from '@buffcore/db';
import { Account, AccountMember, closeAuth, User } from '@buffcore/modules/identity';
import { createTestApp } from '@buffcore/server/testing';
import { expect, it } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';

it('seeds a named owner and viewer in one account and can run again', async () => {
  const t = await createTestApp({ modules: playgroundModules(product), product });
  try {
    const em = t.app.orm.em.fork();
    const runTeam = () => runSeeds(em, 'team', t.app.seedSets(), t.app);
    await runTeam();
    await runTeam();

    const fresh = t.app.orm.em.fork();
    const owner = await fresh.findOneOrFail(User, { email: 'robin@example.test' });
    const viewer = await fresh.findOneOrFail(User, { email: 'dani@example.test' });
    const account = await fresh.findOneOrFail(Account, { displayId: 'A-TEAM42' });
    expect(owner).toMatchObject({ name: 'Robin Lee', locale: 'en', emailVerified: true });
    expect(viewer).toMatchObject({ name: 'Dani Sol', locale: 'es', emailVerified: true });
    expect(account.defaultLocale).toBe('en');

    const members = await fresh.find(AccountMember, { accountId: account.id });
    expect(members.map(({ userId, role, isPrimary }) => ({ userId, role, isPrimary }))).toEqual(
      expect.arrayContaining([
        { userId: owner.id, role: 'owner', isPrimary: true },
        { userId: viewer.id, role: 'viewer', isPrimary: false },
      ]),
    );
    expect(members).toHaveLength(2);
  } finally {
    await closeAuth(t.app);
    await t.close();
  }
}, 120_000);
