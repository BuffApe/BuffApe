import { uuidv7 } from '@buffcore/db';
import type { Ctx, Subject } from '@buffcore/server';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountInvite } from './account-invite-entity.ts';
import { acceptInvite, inviteMember, revokeInvite } from './account-invites.ts';
import { closeAuth } from './auth.ts';
import { AccountMember, User } from './entities.ts';
import { identityModule } from './manifest.ts';
import { leaveAccount, removeMember, removePartRights } from './members.ts';
import { inviteLink } from './membership-points.ts';
import { identityPrivacy } from './privacy.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

/**
 * The limits of an invitation (BR47's fix rounds): nobody gives more than they hold, the account a
 * person signed up with stays theirs, an inviter who left or lost a right brings nobody in, a
 * revoke and an accept never both win, the email goes once the invitation is written and its link
 * hook never sees the token, and invitations go when they are done with.
 */
describe('account invitations give only what the inviter holds', () => {
  let t: TestApp;
  let f: MemberFixture;
  let linked = false;
  /** What each call of the product's link hook was given. */
  let linkArgs: unknown[][] = [];
  /** Run while the email is being sent, as a slow email service would be. */
  let duringSend: (() => Promise<void>) | null = null;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            ...accountRoles,
            manager: [
              'identity.invite_member',
              'identity.revoke_invite',
              'identity.remove_part_rights',
            ],
            inviter: ['identity.invite_member', 'projects.start_change'],
          },
        }),
        projects,
        defineModule({
          key: 'invite_links',
          description: 'Test: the product’s link to accept an invitation',
          contributes: [
            inviteLink.add(async (...args: unknown[]) => {
              linkArgs.push(args);
              return linked ? 'https://app.example.test/invites' : null;
            }),
          ],
        }),
        defineModule({
          key: 'slow_mail',
          description: 'Test: looks at the account while an email is being sent',
          hooks: {
            'server.sendMail': async () => {
              await duringSend?.();
              return null;
            },
          },
        }),
      ],
    });
  });
  beforeEach(async () => {
    f = await memberFixture(t);
    linked = false;
    linkArgs = [];
    duringSend = null;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const onPart = (rights: string[], part?: Subject) => ({
    scope: { part: part ?? f.part, rights },
  });
  const refused = { code: 'forbidden' };

  it('refuses a part manager anything beyond what they hold on that part', async () => {
    for (const rights of [['owner'], ['projects.go_live'], ['builder', 'projects.go_live']]) {
      await expect(
        inviteMember(await f.ctx(f.manager), f.accountId, f.input(onPart(rights))),
      ).rejects.toMatchObject(refused);
    }
    const http = await f.call('POST', '/invites', f.input(onPart(['owner'])), f.manager);
    expect(http.statusCode).toBe(403);
    expect(await t.app.orm.em.fork().count(AccountInvite, { accountId: f.accountId })).toBe(0);
    // What they hold there, they may give.
    await inviteMember(
      await f.ctx(f.manager),
      f.accountId,
      f.input(onPart(['builder', 'manager'])),
    );
    await acceptInvite(await f.ctx(f.guest), f.token());
    expect(await f.membership(f.guest)).toMatchObject({ role: '' });
  });

  it('gives Owner only from an Owner, and an account role only within the inviter’s', async () => {
    await f.rights(f.viewer, 'inviter', []);
    for (const more of [
      { role: 'owner' },
      { role: 'viewer' },
      { role: 'builder', ...onPart(['owner']) },
    ]) {
      await expect(
        inviteMember(await f.ctx(f.viewer), f.accountId, f.input({ scope: undefined, ...more })),
      ).rejects.toMatchObject(refused);
    }
    // Builder starts changes, which the inviter holds: allowed.
    await inviteMember(
      await f.ctx(f.viewer),
      f.accountId,
      f.input({ role: 'builder', scope: undefined }),
    );
    await acceptInvite(await f.ctx(f.guest), f.token());
    expect(await f.membership(f.guest)).toMatchObject({ role: 'builder' });
    // An Owner may invite another Owner, on the account or on one part.
    const email = `${f.stranger}@example.test`;
    await inviteMember(
      await f.ctx(),
      f.accountId,
      f.input({ email, role: 'owner', ...onPart(['owner']) }),
    );
    await acceptInvite(await f.ctx(f.stranger), f.token(f.stranger));
    expect(await f.membership(f.stranger)).toMatchObject({ role: 'owner' });
  });

  it('keeps the account a person signed up with theirs: no other Owner removes them', async () => {
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(
      AccountMember,
      { accountId: f.accountId, userId: f.owner },
      { isPrimary: true },
    );
    await f.rights(f.viewer, 'owner', []);
    await expect(removeMember(await f.ctx(f.viewer), f.accountId, f.owner)).rejects.toMatchObject({
      code: 'own_account',
    });
    expect(await f.membership(f.owner)).toMatchObject({ role: 'owner', isPrimary: true });
    // The other way round is an Owner removing a member, as before.
    await removeMember(await f.ctx(f.owner), f.accountId, f.viewer);
    expect(await f.membership(f.viewer)).toBeNull();
  });

  it.each([
    ['is removed', async (m: MemberFixture) => removeMember(await m.ctx(), m.accountId, m.manager)],
    ['leaves', async (m: MemberFixture) => leaveAccount(await m.ctx(m.manager), m.accountId)],
    [
      'loses the part',
      async (m: MemberFixture) => removePartRights(await m.ctx(), m.accountId, m.manager, m.part),
    ],
  ])('brings nobody in once the inviter %s', async (_how, change) => {
    await inviteMember(await f.ctx(f.manager), f.accountId, f.input());
    const token = f.token();
    await change(f);
    await expect(acceptInvite(await f.ctx(f.guest), token)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
    expect(await f.membership(f.guest)).toBeNull();
  });

  it('lets an inviter who still holds it bring the person in', async () => {
    await inviteMember(await f.ctx(f.manager), f.accountId, f.input());
    await acceptInvite(await f.ctx(f.guest), f.token());
    expect(await f.membership(f.guest)).toMatchObject({
      rights: [{ gives: 'builder', part: f.part }],
    });
  });

  it('never lets a revoke and an accept both win', async () => {
    for (let round = 0; round < 4; round += 1) {
      const email = `${uuidv7()}@example.test`;
      const person = uuidv7();
      const em = t.app.orm.em.fork();
      em.create(User, { id: person, name: 'Test Person', email, emailVerified: true });
      await em.flush();
      const sent = await inviteMember(await f.ctx(), f.accountId, f.input({ email }));
      const token = t.app.outbox
        .findLast((m) => m.to === email)
        ?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
      const [revoked, accepted] = await Promise.allSettled([
        revokeInvite(await f.ctx(), f.accountId, sent.id),
        acceptInvite(await f.ctx(person), token ?? ''),
      ]);
      expect([revoked.status, accepted.status].filter((s) => s === 'fulfilled')).toHaveLength(1);
      const row = await t.app.orm.em.fork().findOneOrFail(AccountInvite, { id: sent.id });
      const member = await f.membership(person);
      if (accepted.status === 'fulfilled')
        expect([row.revokedAt, member?.role]).toEqual([null, '']);
      else expect([row.acceptedAt, member]).toEqual([null, null]);
    }
  });

  it('sends the template in the product’s language to a new address, with the product’s link', async () => {
    const email = `${uuidv7()}@example.test`;
    const spanish = t.app.ctx({ actor: await f.actor(), locale: 'es' });
    await inviteMember(spanish, f.accountId, f.input({ email }));
    const plain = t.app.outbox.findLast((m) => m.to === email);
    expect(plain).toMatchObject({
      template: 'emails.accountInvite',
      subject: 'Your invitation to test',
    });
    expect(plain?.html).toContain('<html');
    expect(plain?.text).not.toContain('Accept it here');
    linked = true;
    await inviteMember(await f.ctx(), f.accountId, f.input());
    const mail = t.app.outbox.findLast((m) => m.to === f.email());
    const token = f.token();
    expect(mail?.subject).toBe('Tu invitación a test');
    expect(mail?.text).toContain(`https://app.example.test/invites#${token}`);
    expect(mail?.text).toContain('Acéptala aquí');
    // The hook is given the request alone, never the token.
    expect(linkArgs.map((args) => args.length)).toEqual([1, 1]);
  });

  it('sends the email once the invitation is written, never holding the account', async () => {
    const seen: { locked: boolean; written: number }[] = [];
    duringSend = async () => {
      const em = t.app.orm.em.fork();
      const lock = 'select id from accounts where id = ? for update nowait';
      const locked = await em
        .transactional((tx) => tx.execute(lock, [f.accountId]))
        .then(() => false)
        .catch(() => true);
      seen.push({ locked, written: await em.count(AccountInvite, { accountId: f.accountId }) });
    };
    await inviteMember(await f.ctx(), f.accountId, f.input());
    expect(seen).toEqual([{ locked: false, written: 1 }]);
  });

  it('deletes finished invitations after 30 days, and a person’s in every account', async () => {
    const em = t.app.orm.em.fork();
    const days = (n: number) => new Date(Date.now() - n * 86_400_000);
    const row = (
      email: string,
      at: Partial<{ acceptedAt: Date; revokedAt: Date; expiresAt: Date }>,
      accountId = f.accountId,
    ) =>
      em.create(AccountInvite, {
        accountId,
        invitedBy: f.owner,
        inviteEmail: email,
        role: 'viewer',
        scope: null,
        inviteTokenHash: uuidv7(),
        expiresAt: new Date(Date.now() + 86_400_000),
        ...at,
      });
    const old = [
      row('a@example.test', { acceptedAt: days(31) }),
      row('b@example.test', { revokedAt: days(31) }),
      row('c@example.test', { expiresAt: days(31) }),
    ];
    const kept = [
      row('d@example.test', { acceptedAt: days(29) }),
      row('e@example.test', { expiresAt: days(29) }),
      row('f@example.test', {}),
    ];
    const theirs = [row(f.email(), {}), row(f.email(), {}, f.otherId)];
    await em.flush();
    const answer = (to: string) => {
      const found = identityPrivacy.find((c) => 'to' in c && c.to === to);
      if (!found || !('answer' in found)) throw new Error(`Missing ${to}`);
      return found.answer as (ctx: Ctx, input: unknown) => Promise<unknown>;
    };
    await answer('privacy.onRetention')(t.app.ctx(), {});
    const left = async (rows: { id: string }[]) =>
      t.app.orm.em.fork().count(AccountInvite, { id: { $in: rows.map((r) => r.id) } });
    expect(await left(old)).toBe(0);
    expect(await left(kept)).toBe(3);
    await answer('privacy.onDeleteAccount')(t.app.ctx(), {
      accountId: f.homeId,
      userIds: [f.guest],
    });
    expect(await left(theirs)).toBe(0);
    expect(await left(kept)).toBe(3);
  });
});
