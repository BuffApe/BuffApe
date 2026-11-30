import type { Right } from '@buffcore/contracts/identity';
import { uuidv7 } from '@buffcore/db';
import type { Actor, Ctx } from '@buffcore/server';
import { actAs, type TestApp } from '@buffcore/server/testing';
import { Account, AccountMember, User } from '../entities.ts';
import { carriedAccounts } from '../service.ts';
import { PROJECTS } from './projects.ts';

/**
 * Synthetic accounts, people and parts; each test gets its own records. An actor carries the
 * accounts a session would give it now (`carriedAccounts`): the manager's, with single rights
 * only, in `rightsOnlyAccountIds`.
 */
export async function memberFixture(t: TestApp) {
  const [accountId, otherId, homeId, owner, manager, viewer, guest, stranger, p1, p2, px] =
    Array.from({ length: 11 }, () => uuidv7()) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
  PROJECTS.set(p1, accountId).set(p2, accountId).set(px, otherId);
  const part = { type: 'project', id: p1 };
  const otherPart = { type: 'project', id: p2 };
  const em = t.app.orm.em.fork();
  for (const id of [accountId, otherId, homeId])
    em.create(Account, { id, displayId: `A-${id}`, kind: 'default' });
  for (const id of [owner, manager, viewer, guest, stranger]) {
    em.create(User, {
      id,
      name: 'Test Person',
      email: `${id}@example.test`,
      emailVerified: true,
      locale: id === guest ? 'es' : 'en',
    });
  }
  em.create(AccountMember, { accountId, userId: owner, role: 'owner' });
  em.create(AccountMember, {
    accountId,
    userId: manager,
    role: '',
    rights: [
      { gives: 'manager', part },
      { gives: 'builder', part },
    ],
  });
  em.create(AccountMember, { accountId, userId: viewer, role: 'viewer' });
  em.create(AccountMember, { accountId: homeId, userId: guest, role: 'owner', isPrimary: true });
  await em.flush();
  const actor = async (id = owner, overrides: Partial<Actor> = {}): Promise<Actor> => ({
    kind: 'member',
    id,
    ...(await carriedAccounts(t.app.orm.em.fork(), id)),
    ...overrides,
  });
  const ctx = async (id = owner, overrides: Partial<NonNullable<Ctx['actor']>> = {}) =>
    t.app.ctx({ actor: await actor(id, overrides) });
  const call = async (
    method: 'GET' | 'POST' | 'DELETE' | 'PUT',
    path: string,
    body?: unknown,
    id = owner,
  ) =>
    t.server.inject({
      method,
      url: `/v1/accounts/${accountId}${path}`,
      headers: actAs(await actor(id)),
      ...(body === undefined ? {} : { payload: body as object }),
    });
  const membership = (id: string) =>
    t.app.orm.em.fork().findOne(AccountMember, { accountId, userId: id });
  const rights = async (id: string, role: string, rights: Right[]) => {
    const fresh = t.app.orm.em.fork();
    const row = await fresh.findOne(AccountMember, { accountId, userId: id });
    if (row) {
      row.role = role;
      row.rights = rights;
    } else fresh.create(AccountMember, { accountId, userId: id, role, rights });
    await fresh.flush();
  };
  return {
    accountId,
    otherId,
    homeId,
    owner,
    manager,
    viewer,
    guest,
    stranger,
    part,
    otherPart,
    elsewhere: { type: 'project', id: px },
    ctx,
    actor,
    call,
    membership,
    rights,
    email: (id = guest) => `${id}@example.test`,
    input: (more = {}) => ({
      email: `${guest}@example.test`,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      scope: { part, rights: ['builder'] },
      ...more,
    }),
    token: (id = guest) => {
      const mail = t.app.outbox.findLast(
        (m) => m.to === `${id}@example.test` && m.template === 'emails.accountInvite',
      );
      const token = mail?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
      if (!token) throw new Error('Expected invitation in fake outbox');
      return token;
    },
  };
}

export type MemberFixture = Awaited<ReturnType<typeof memberFixture>>;
