import { uuidv7 } from '@buffcore/db';
import { defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { leaveAccount, leavePart, removeMember, removePartRights } from './members.ts';
import { type MembershipChange, onMembershipChanged } from './membership-points.ts';
import { holdsRight } from './rights.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

describe('leaving accounts and managing people on a part', () => {
  let t: TestApp;
  let f: MemberFixture;
  let changes: MembershipChange[] = [];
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
          },
        }),
        audit,
        projects,
        defineModule({
          key: 'observer',
          description: 'Membership observer for tests',
          contributes: [
            onMembershipChanged.add(async (_ctx, change) => {
              changes.push(change);
            }),
          ],
        }),
      ],
    });
  });
  beforeEach(async () => {
    f = await memberFixture(t);
    changes = [];
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('a member leaves an account, keeping their other account and login', async () => {
    await f.rights(f.guest, '', [{ gives: 'builder', part: f.part }]);
    expect((await f.call('POST', '/leave', undefined, f.guest)).json()).toEqual({ ok: true });
    expect(await f.membership(f.guest)).toBeNull();
    expect(
      await t.app.orm.em.fork().findOne(AccountMember, { accountId: f.homeId, userId: f.guest }),
    ).toMatchObject({ role: 'owner', isPrimary: true });
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.part)).toBe(false);
    await expect(leaveAccount(await f.ctx(f.stranger), f.accountId)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(leaveAccount(await f.ctx(), uuidv7())).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      leaveAccount(await f.ctx(f.viewer, { accountIds: [] }), f.accountId),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('only an account Owner removes a member, even if the caller has operator owner roles', async () => {
    expect((await f.call('DELETE', `/members/${f.viewer}`, undefined, f.manager)).statusCode).toBe(
      403,
    );
    await expect(
      removeMember(
        await f.ctx(f.stranger, { kind: 'operator', roles: ['owner'] }),
        f.accountId,
        f.viewer,
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect((await f.call('DELETE', `/members/${f.viewer}`)).json()).toEqual({ ok: true });
    expect(await f.membership(f.viewer)).toBeNull();
    await expect(removeMember(await f.ctx(), f.accountId, f.stranger)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('the last Owner cannot leave, remove themselves, or be demoted', async () => {
    expect((await f.call('POST', '/leave')).json()).toMatchObject({ code: 'account_owner_needed' });
    expect((await f.call('DELETE', `/members/${f.owner}`)).json()).toMatchObject({
      code: 'account_owner_needed',
    });
    expect(
      (await f.call('PUT', `/members/${f.owner}/rights`, { role: '', rights: [] })).json(),
    ).toMatchObject({ code: 'account_owner_needed' });
    expect(await f.membership(f.owner)).toMatchObject({ role: 'owner' });
    expect(changes).toEqual([]);
  });

  it('with two Owners one can leave, and concurrent departures preserve the other', async () => {
    await f.rights(f.viewer, 'owner', []);
    const attempts = await Promise.allSettled([
      leaveAccount(await f.ctx(), f.accountId),
      leaveAccount(await f.ctx(f.viewer), f.accountId),
    ]);
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((a) => a.status === 'rejected')).toHaveLength(1);
    expect(
      await t.app.orm.em.fork().count(AccountMember, { accountId: f.accountId, role: 'owner' }),
    ).toBe(1);
  });

  it('an Owner can remove another Owner, but not the last one', async () => {
    await f.rights(f.viewer, 'owner', []);
    await removeMember(await f.ctx(), f.accountId, f.viewer);
    await expect(removeMember(await f.ctx(), f.accountId, f.owner)).rejects.toMatchObject({
      code: 'account_owner_needed',
    });
  });

  it('concurrent removal and set_rights cannot eliminate both Owners', async () => {
    await f.rights(f.viewer, 'owner', []);
    const attempts = await Promise.all([
      f.call('DELETE', `/members/${f.viewer}`),
      f.call('PUT', `/members/${f.owner}/rights`, { role: 'viewer', rights: [] }),
    ]);
    expect(attempts.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(attempts.some((r) => [403, 409].includes(r.statusCode))).toBe(true);
    expect(
      await t.app.orm.em.fork().count(AccountMember, { accountId: f.accountId, role: 'owner' }),
    ).toBe(1);
  });

  it('leaving a part removes only single rights there, preserving account and other parts', async () => {
    await f.rights(f.viewer, 'viewer', [
      { gives: 'builder', part: f.part },
      { gives: 'builder', part: f.otherPart },
      { gives: 'projects.go_live' },
    ]);
    expect((await f.call('POST', '/parts/leave', { part: f.part }, f.viewer)).json()).toEqual({
      ok: true,
    });
    expect(await f.membership(f.viewer)).toMatchObject({
      role: 'viewer',
      rights: [{ gives: 'builder', part: f.otherPart }, { gives: 'projects.go_live' }],
    });
    expect(await holdsRight(await f.ctx(f.viewer), 'projects.start_change', f.part)).toBe(false);
    expect(await holdsRight(await f.ctx(f.viewer), 'projects.go_live', f.part)).toBe(true);
    await expect(leavePart(await f.ctx(f.viewer), f.accountId, f.part)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(leavePart(await f.ctx(f.stranger), f.accountId, f.part)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(leavePart(await f.ctx(f.viewer), f.accountId, f.elsewhere)).rejects.toMatchObject({
      code: 'validation_failed',
    });
  });

  it('a part manager removes rights without any account role or account-wide management right', async () => {
    await f.rights(f.guest, '', [
      { gives: 'builder', part: f.part },
      { gives: 'builder', part: f.otherPart },
    ]);
    expect(
      await holdsRight(await f.ctx(f.manager), 'identity.remove_part_rights', {
        type: 'account',
        id: f.accountId,
      }),
    ).toBe(false);
    expect(
      (
        await f.call('POST', `/members/${f.guest}/part-rights/remove`, { part: f.part }, f.manager)
      ).json(),
    ).toEqual({ ok: true });
    expect(await f.membership(f.guest)).toMatchObject({
      role: '',
      rights: [{ gives: 'builder', part: f.otherPart }],
    });
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.part)).toBe(false);
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.otherPart)).toBe(true);
  });

  it('never removes an account Owner’s rights, including from another Owner', async () => {
    await f.rights(f.owner, 'owner', [{ gives: 'builder', part: f.part }]);
    await f.rights(f.viewer, 'owner', []);
    for (const who of [f.manager, f.viewer, f.owner]) {
      await expect(
        removePartRights(await f.ctx(who), f.accountId, f.owner, f.part),
      ).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect((await f.membership(f.owner))?.rights).toHaveLength(1);
    // An Owner can give up their own single rights; ownership remains.
    await leavePart(await f.ctx(), f.accountId, f.part);
    expect(await f.membership(f.owner)).toMatchObject({ role: 'owner', rights: [] });
  });

  it.each(['role', 'account grant', 'part grant', 'owner on part'])(
    'refuses someone holding more through %s',
    async (source) => {
      const extra = source === 'owner on part' ? 'owner' : 'projects.go_live';
      await f.rights(f.guest, source === 'role' ? 'launcher' : '', [
        { gives: 'builder', part: f.part },
        ...(source === 'role'
          ? []
          : [{ gives: extra, ...(source === 'account grant' ? {} : { part: f.part }) }]),
      ]);
      if (source === 'role')
        await t.app.orm.em
          .fork()
          .execute('update accounts set roles = ?::jsonb where id = ?', [
            JSON.stringify({ launcher: ['projects.go_live'] }),
            f.accountId,
          ]);
      await expect(
        removePartRights(await f.ctx(f.manager), f.accountId, f.guest, f.part),
      ).rejects.toMatchObject({ code: 'forbidden' });
      expect((await f.membership(f.guest))?.rights.length).toBeGreaterThan(0);
    },
  );

  it('compares action sets, not counts or role names; equal rights can be removed', async () => {
    await f.rights(f.manager, '', [
      { gives: 'identity.remove_part_rights', part: f.part },
      { gives: 'projects.start_change', part: f.part },
    ]);
    await f.rights(f.guest, '', [{ gives: 'projects.go_live', part: f.part }]);
    await expect(
      removePartRights(await f.ctx(f.manager), f.accountId, f.guest, f.part),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await f.rights(f.guest, '', [{ gives: 'builder', part: f.part }]);
    await removePartRights(await f.ctx(f.manager), f.accountId, f.guest, f.part);
    expect(await f.membership(f.guest)).toBeNull();
  });

  it('refuses a manager on another part, an ordinary viewer, a stranger, or a missing target', async () => {
    await expect(
      removePartRights(await f.ctx(f.viewer), f.accountId, f.stranger, f.part),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await f.rights(f.guest, '', [{ gives: 'builder', part: f.otherPart }]);
    for (const who of [f.manager, f.viewer, f.stranger]) {
      expect(
        (await f.call('POST', `/members/${f.guest}/part-rights/remove`, { part: f.otherPart }, who))
          .statusCode,
      ).toBe(403);
    }
    await expect(
      removePartRights(await f.ctx(), f.accountId, f.stranger, f.part),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      removePartRights(await f.ctx(), f.accountId, f.guest, f.elsewhere),
    ).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('audits and emits a hook for every leave and removal, naming the actor and scope', async () => {
    await f.rights(f.guest, '', [
      { gives: 'builder', part: f.part },
      { gives: 'builder', part: f.otherPart },
    ]);
    await removePartRights(await f.ctx(f.manager), f.accountId, f.guest, f.part);
    await leavePart(await f.ctx(f.manager), f.accountId, f.part);
    await removeMember(await f.ctx(), f.accountId, f.viewer);
    await leaveAccount(await f.ctx(f.guest), f.accountId);
    const steps = ['remove_part_rights', 'leave_part', 'remove_member', 'leave_account'];
    expect(changes.map((c) => c.step)).toEqual(steps);
    expect(changes[0]).toEqual({
      step: steps[0],
      accountId: f.accountId,
      userId: f.guest,
      memberId: f.guest,
      part: f.part,
    });
    const rows = await t.app.orm.em
      .fork()
      .find(AuditLog, { objectId: f.accountId }, { orderBy: { at: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(steps.map((s) => `identity.${s}`));
    expect(rows.map((r) => r.actorId)).toEqual([f.manager, f.manager, f.owner, f.guest]);
  });

  it('all four function forms refuse machines and previews, and require sign-in', async () => {
    const actions = [
      (ctx: Awaited<ReturnType<MemberFixture['ctx']>>) => leaveAccount(ctx, f.accountId),
      (ctx: Awaited<ReturnType<MemberFixture['ctx']>>) => leavePart(ctx, f.accountId, f.part),
      (ctx: Awaited<ReturnType<MemberFixture['ctx']>>) => removeMember(ctx, f.accountId, f.viewer),
      (ctx: Awaited<ReturnType<MemberFixture['ctx']>>) =>
        removePartRights(ctx, f.accountId, f.viewer, f.part),
    ];
    for (const action of actions) {
      await expect(action(t.app.ctx({ actor: null }))).rejects.toMatchObject({
        code: 'unauthenticated',
      });
      await expect(action(await f.ctx(f.owner, { via: 'mcp' }))).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(action(await f.ctx(f.owner, { preview: {} }))).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
  });
});
