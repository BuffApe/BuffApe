import type { Right } from '@buffcore/contracts/identity';
import { type Ctx, defineModule } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { inviteMember } from './account-invites.ts';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { leavePart, removePartRights } from './members.ts';
import { type MembershipChange, onMembershipChanged } from './membership-points.ts';
import { holdingOf, holdsRight } from './rights.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

const steps = ['remove_part_rights', 'leave_part'] as const;
type PartStep = (typeof steps)[number];

describe('part departures end only memberships left with nothing', () => {
  let t: TestApp;
  let f: MemberFixture;
  let changes: MembershipChange[];
  let observe: ((ctx: Ctx, change: MembershipChange) => Promise<void>) | undefined;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            ...accountRoles,
            manager: ['identity.invite_member', 'identity.remove_part_rights'],
          },
        }),
        audit,
        projects,
        defineModule({
          key: 'observer',
          description: 'Observe a part departure before it commits',
          contributes: [
            onMembershipChanged.add(async (ctx, change) => {
              changes.push(change);
              await observe?.(ctx, change);
            }),
          ],
        }),
      ],
    });
  });
  beforeEach(async () => {
    f = await memberFixture(t);
    changes = [];
    observe = undefined;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  const auditRows = () => t.app.orm.em.fork().find(AuditLog, { objectId: f.accountId });
  const drop = async (step: PartStep) =>
    step === 'leave_part'
      ? leavePart(await f.ctx(f.guest), f.accountId, f.part)
      : removePartRights(await f.ctx(f.manager), f.accountId, f.guest, f.part);

  it.each(steps)(
    '%s ends a part-only membership and lets its manager invite again',
    async (step) => {
      await f.rights(f.guest, '', [{ gives: 'builder', part: f.part }]);
      const previous = await f.ctx(f.guest);
      const manager = await f.ctx(f.manager);
      expect(await holdsRight(manager, 'identity.remove_part_rights', f.part)).toBe(true);
      expect(
        await holdsRight(manager, 'identity.remove_part_rights', {
          type: 'account',
          id: f.accountId,
        }),
      ).toBe(false);
      await drop(step);
      expect(await f.membership(f.guest)).toBeNull();
      expect(await holdingOf(previous, f.guest, f.accountId)).toBeNull();
      expect(await holdsRight(previous, 'projects.start_change', f.part)).toBe(false);
      expect(
        await t.app.orm.em.fork().findOne(AccountMember, { accountId: f.homeId, userId: f.guest }),
      ).toMatchObject({ role: 'owner', isPrimary: true });
      expect(changes).toEqual([
        {
          step,
          accountId: f.accountId,
          userId: f.guest,
          memberId: f.guest,
          part: f.part,
          ended: true,
        },
      ]);
      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: `identity.${step}`,
        actorId: step === 'leave_part' ? f.guest : f.manager,
        detail: { userId: f.guest, part: f.part, ended: true },
      });
      const invited = await inviteMember(manager, f.accountId, f.input());
      expect(invited).toMatchObject({
        email: f.email(),
        scope: { part: f.part, rights: ['builder'] },
      });
    },
  );

  describe.each(steps)('%s retains a membership that still has a reason to exist', (step) => {
    it.each(['role', 'other part', 'account right', 'primary'])(
      'keeps its %s and omits ended from the audit and hook',
      async (reason) => {
        const role = reason === 'role' ? 'builder' : '';
        const kept: Right[] =
          reason === 'other part'
            ? [{ gives: 'builder', part: f.otherPart }]
            : reason === 'account right'
              ? [{ gives: 'projects.start_change' }]
              : [];
        await f.rights(f.guest, role, [{ gives: 'builder', part: f.part }, ...kept]);
        if (reason === 'primary')
          await t.app.orm.em
            .fork()
            .nativeUpdate(
              AccountMember,
              { accountId: f.accountId, userId: f.guest },
              { isPrimary: true },
            );
        await drop(step);
        expect(await f.membership(f.guest)).toMatchObject({
          role,
          rights: kept,
          isPrimary: reason === 'primary',
        });
        expect(changes).toEqual([
          { step, accountId: f.accountId, userId: f.guest, memberId: f.guest, part: f.part },
        ]);
        const rows = await auditRows();
        expect(rows).toHaveLength(1);
        expect(rows[0]?.action).toBe(`identity.${step}`);
        expect(rows[0]?.detail).toEqual({ userId: f.guest, part: f.part });
        await expect(
          inviteMember(await f.ctx(f.manager), f.accountId, f.input()),
        ).rejects.toMatchObject({
          code: 'already_member',
        });
      },
    );
  });

  it.each(steps)('%s notifies subscribers of the flushed removal before commit', async (step) => {
    await f.rights(f.guest, '', [{ gives: 'builder', part: f.part }]);
    observe = async (ctx, change) => {
      expect(change).toEqual({
        step,
        accountId: f.accountId,
        userId: f.guest,
        memberId: f.guest,
        part: f.part,
        ended: true,
      });
      expect(await holdingOf(ctx, f.guest, f.accountId)).toBeNull();
      // A separate connection still sees the row until the action's transaction commits.
      expect(await f.membership(f.guest)).not.toBeNull();
    };
    await drop(step);
    expect(changes).toHaveLength(1);
    expect(await f.membership(f.guest)).toBeNull();
  });

  it.each(steps)('%s rolls the removal back when a subscriber throws', async (step) => {
    const rights = [{ gives: 'builder', part: f.part }];
    await f.rights(f.guest, '', rights);
    observe = async (ctx, change) => {
      expect(change).toMatchObject({ step, ended: true });
      expect(await holdingOf(ctx, f.guest, f.accountId)).toBeNull();
      throw new Error('test rollback');
    };
    await expect(drop(step)).rejects.toThrow('test rollback');
    expect(changes).toHaveLength(1);
    expect(await f.membership(f.guest)).toMatchObject({ role: '', rights });
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.part)).toBe(true);
    expect(await auditRows()).toEqual([]);
  });

  it.each(steps)('%s audits what happened when a subscriber changes its copy', async (step) => {
    await f.rights(f.guest, '', [{ gives: 'builder', part: f.part }]);
    observe = async (_ctx, change) => {
      delete change.ended;
      change.userId = f.manager;
    };
    await drop(step);
    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ detail: { userId: f.guest, part: f.part, ended: true } });
  });

  it.each(['no right here', 'more rights here', 'Owner'])(
    'refuses removal with %s and changes nothing',
    async (reason) => {
      const role = reason === 'Owner' ? 'owner' : '';
      const rights = [
        { gives: 'builder', part: f.part },
        ...(reason === 'more rights here' ? [{ gives: 'projects.go_live', part: f.part }] : []),
      ];
      await f.rights(f.guest, role, rights);
      const before = await f.membership(f.guest);
      const caller = reason === 'no right here' ? f.viewer : f.manager;
      await expect(
        removePartRights(await f.ctx(caller), f.accountId, f.guest, f.part),
      ).rejects.toMatchObject({ code: 'forbidden' });
      expect(await f.membership(f.guest)).toEqual(before);
      expect(changes).toEqual([]);
      expect(await auditRows()).toEqual([]);
    },
  );
});
