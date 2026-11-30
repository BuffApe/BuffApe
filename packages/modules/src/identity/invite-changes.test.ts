import { createHash } from 'node:crypto';
import { INVITE_MAX_DAYS } from '@buffcore/contracts/identity';
import { type Ctx, defineModule, runAction } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { AccountInvite } from './account-invite-entity.ts';
import {
  acceptInvite,
  changeInvite,
  inviteMember,
  resendInvite,
  revokeInvite,
} from './account-invites.ts';
import { closeAuth } from './auth.ts';
import { accountMembers, memberContacts } from './lookups.ts';
import { identityModule } from './manifest.ts';
import { onMembershipChanged } from './membership-points.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';

describe('updating account invitations', () => {
  let t: TestApp;
  let f: MemberFixture;
  let onResend: (() => Promise<void>) | undefined;
  let onChange: ((ctx: Ctx) => Promise<void>) | undefined;

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            ...accountRoles,
            manager: ['identity.invite_member', 'identity.revoke_invite'],
            inviter: ['identity.invite_member', 'identity.revoke_invite', 'projects.start_change'],
          },
        }),
        audit,
        projects,
        defineModule({
          key: 'observer',
          description: 'Observe resends under the account lock.',
          contributes: [
            onMembershipChanged.add(async (ctx, change) => {
              if (change.step === 'resend_invite') await onResend?.();
              if (change.step === 'change_invite') await onChange?.(ctx);
            }),
          ],
        }),
      ],
    });
  });
  beforeEach(async () => {
    f = await memberFixture(t);
    onResend = undefined;
    onChange = undefined;
  });
  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  const row = (id: string) => t.app.orm.em.fork().findOneOrFail(AccountInvite, { id });
  const audits = (action: string) =>
    t.app.orm.em.fork().find(AuditLog, { objectId: f.accountId, action });

  it.each(['new', 'before the migration'])(
    'resends a %s invitation with its original validity on every rotation',
    async (age) => {
      const sent = await inviteMember(await f.ctx(), f.accountId, f.input({ role: 'viewer' }));
      const token = f.token();
      const validity = Date.parse(sent.expiresAt) - Date.parse(sent.createdAt);
      if (age === 'before the migration') {
        await t.app.orm.em
          .fork()
          .nativeUpdate(AccountInvite, { id: sent.id }, { validityMs: null });
      }
      const fixed = {
        id: sent.id,
        role: sent.role,
        scope: sent.scope,
        createdAt: sent.createdAt,
        invitedBy: sent.invitedBy,
      };
      let previous = token;
      let expiry = Date.parse(sent.expiresAt);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const before = Date.now();
        const result = await f.call('POST', `/invites/${sent.id}/resend`);
        const after = Date.now();
        expect(result.statusCode).toBe(200);
        expect(result.json()).toMatchObject({ ...fixed, emailSent: true });
        expect(result.json()).not.toHaveProperty('link');
        expect(f.token()).not.toBe(previous);
        await expect(acceptInvite(await f.ctx(f.guest), previous)).rejects.toMatchObject({
          code: 'invite_invalid',
        });
        const renewed = Date.parse(result.json().expiresAt);
        expect(renewed).toBeGreaterThan(expiry);
        expect(renewed - validity).toBeGreaterThanOrEqual(before);
        expect(renewed - validity).toBeLessThanOrEqual(after);
        expect(await row(sent.id)).toMatchObject({
          validityMs: validity,
          inviteTokenHash: createHash('sha256').update(f.token()).digest('hex'),
        });
        previous = f.token();
        expiry = renewed;
      }
      expect(await t.app.orm.em.fork().count(AccountInvite, { accountId: f.accountId })).toBe(1);
      expect(await audits('identity.resend_invite')).toMatchObject([
        { actorId: f.owner, detail: { inviteId: sent.id } },
        { actorId: f.owner, detail: { inviteId: sent.id } },
      ]);
      await acceptInvite(await f.ctx(f.guest), previous);
      expect(await f.membership(f.guest)).toMatchObject({
        role: 'viewer',
        rights: [{ gives: 'builder', part: f.part }],
      });
    },
  );

  it('caps the derived validity of a previously resent invitation after a migration round trip', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const maxValidity = INVITE_MAX_DAYS * 86_400_000;
    // A resend can leave expiry far from creation. Rolling the migration back loses validityMs.
    await t.app.orm.em
      .fork()
      .nativeUpdate(
        AccountInvite,
        { id: sent.id },
        { createdAt: new Date(Date.now() - maxValidity), validityMs: null },
      );

    const before = Date.now();
    const result = await f.call('POST', `/invites/${sent.id}/resend`);
    const after = Date.now();
    expect(result.statusCode).toBe(200);
    const renewed = Date.parse(result.json().expiresAt);
    expect(renewed - maxValidity).toBeGreaterThanOrEqual(before);
    expect(renewed - maxValidity).toBeLessThanOrEqual(after);
    expect((await row(sent.id)).validityMs).toBe(maxValidity);
  });

  it('refuses the old token even if acceptance found its hash before the resend committed', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const token = f.token();
    const owner = await f.ctx();
    const recipient = await f.ctx(f.guest);
    const flushed = Promise.withResolvers<void>();
    const allowCommit = Promise.withResolvers<void>();
    const lookedUp = Promise.withResolvers<void>();
    onResend = async () => {
      flushed.resolve();
      await allowCommit.promise;
    };
    const lookup = recipient.em.findOne.bind(recipient.em);
    vi.spyOn(recipient.em, 'findOne').mockImplementation(async (...args) => {
      const found = await lookup(...args);
      lookedUp.resolve();
      return found;
    });
    const resending = resendInvite(owner, f.accountId, sent.id);
    await flushed.promise;
    const accepting = expect(acceptInvite(recipient, token)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
    await lookedUp.promise;
    allowCommit.resolve();
    await Promise.all([resending, accepting]);
    expect(await f.membership(f.guest)).toBeNull();
    await acceptInvite(await f.ctx(f.guest), f.token());
  });

  it('shares revoke permissions for resend and change, including current rights and account', async () => {
    const sent = await inviteMember(await f.ctx(f.manager), f.accountId, f.input());
    const patch = { scope: { part: f.part, rights: ['projects.start_change'] } };
    const target = { accountId: f.accountId, inviteId: sent.id };
    const original = await row(sent.id);
    await f.rights(f.manager, '', [
      { gives: 'identity.invite_member', part: f.part },
      { gives: 'builder', part: f.part },
    ]);
    await f.rights(f.viewer, 'inviter', []);
    for (const id of [f.manager, f.viewer, f.guest]) {
      const ctx = await f.ctx(id);
      await expect(resendInvite(ctx, f.accountId, sent.id)).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(changeInvite(ctx, f.accountId, sent.id, patch)).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
    const otherAccount = { ...target, accountId: f.homeId };
    const outsider = await f.ctx(f.guest);
    await expect(
      runAction(outsider, 'identity.resend_invite', { params: otherAccount }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      runAction(outsider, 'identity.change_invite', { params: otherAccount, body: patch }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await row(sent.id)).toEqual(original);
    expect(await audits('identity.resend_invite')).toEqual([]);
    expect(await audits('identity.change_invite')).toEqual([]);
    const owner = await f.ctx();
    await expect(
      runAction(owner, 'identity.resend_invite', { params: target }),
    ).resolves.toMatchObject({ id: sent.id, invitedBy: f.manager });
    await expect(
      runAction(owner, 'identity.change_invite', { params: target, body: patch }),
    ).resolves.toMatchObject({ id: sent.id, invitedBy: f.owner, ...patch });
  });

  it('checks both Owner and held actions on the resulting grant', async () => {
    await f.rights(f.viewer, 'inviter', []);
    const ctx = await f.ctx(f.viewer);
    const sent = await inviteMember(ctx, f.accountId, f.input({ role: 'builder' }));
    for (const patch of [
      { role: 'owner' },
      { role: 'viewer' },
      { scope: { part: f.part, rights: ['owner'] } },
      { scope: { part: f.part, rights: ['projects.go_live'] } },
    ]) {
      await expect(changeInvite(ctx, f.accountId, sent.id, patch)).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
    await expect(
      changeInvite(ctx, f.accountId, sent.id, { role: null, scope: null }),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    expect(await audits('identity.change_invite')).toEqual([]);
    const reduced = await f.call('POST', `/invites/${sent.id}/change`, { role: null }, f.viewer);
    expect(reduced.statusCode).toBe(200);
    expect(reduced.json()).toMatchObject({ id: sent.id, role: null, scope: sent.scope });
    const owner = await changeInvite(await f.ctx(), f.accountId, sent.id, {
      role: 'owner',
      scope: null,
    });
    expect(owner).toMatchObject({ role: 'owner', scope: null });
    await acceptInvite(await f.ctx(f.guest), f.token());
    expect(await f.membership(f.guest)).toMatchObject({ role: 'owner', rights: [] });
  });

  it('records the new inviter and checks that person at acceptance', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const token = f.token();
    await f.rights(f.viewer, 'owner', []);
    const changed = await changeInvite(await f.ctx(f.viewer), f.accountId, sent.id, {
      role: 'builder',
    });
    expect(changed).toMatchObject({
      id: sent.id,
      invitedBy: f.viewer,
      role: 'builder',
      scope: sent.scope,
      expiresAt: sent.expiresAt,
    });
    expect(await row(sent.id)).toMatchObject({ invitedBy: f.viewer });
    expect(await audits('identity.change_invite')).toMatchObject([
      { actorId: f.viewer, detail: { inviteId: sent.id } },
    ]);
    // The original inviter still owns the account. The new inviter loses their grant.
    await f.rights(f.viewer, 'viewer', []);
    await expect(acceptInvite(await f.ctx(f.guest), token)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
    expect(await f.membership(f.guest)).toBeNull();
  });

  it('takes the account lock while changing a grant and rolls back on hook failure', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const original = await row(sent.id);
    onChange = async (ctx) => {
      const em = t.app.orm.em.fork();
      const lock = 'select id from accounts where id = ? for update nowait';
      await expect(em.transactional((tx) => tx.execute(lock, [f.accountId]))).rejects.toMatchObject(
        { code: '55P03' },
      );
      expect(await ctx.em.findOneOrFail(AccountInvite, { id: sent.id })).toMatchObject({
        role: 'viewer',
      });
      expect(await row(sent.id)).toEqual(original);
      throw new Error('test rollback');
    };
    await expect(
      changeInvite(await f.ctx(), f.accountId, sent.id, { role: 'viewer' }),
    ).rejects.toThrow('test rollback');
    expect(await row(sent.id)).toEqual(original);
    expect(await audits('identity.change_invite')).toEqual([]);
  });

  it.each(['revoked', 'expired', 'accepted'])(
    'refuses to resend or change a %s invitation',
    async (state) => {
      const ctx: Ctx = await f.ctx();
      const sent = await inviteMember(ctx, f.accountId, f.input());
      if (state === 'revoked') await revokeInvite(ctx, f.accountId, sent.id);
      if (state === 'expired')
        await ctx.em.nativeUpdate(AccountInvite, { id: sent.id }, { expiresAt: new Date(0) });
      if (state === 'accepted') await acceptInvite(await f.ctx(f.guest), f.token());
      await expect(resendInvite(ctx, f.accountId, sent.id)).rejects.toMatchObject({
        code: 'invite_invalid',
      });
      await expect(
        changeInvite(ctx, f.accountId, sent.id, { role: 'viewer' }),
      ).rejects.toMatchObject({ code: 'invite_invalid' });
    },
  );

  it('associates people with their addresses in the contact read only', async () => {
    const em = t.app.orm.em.fork();
    const contacts = await memberContacts(em, f.accountId);
    expect(contacts).toHaveLength(2);
    expect(contacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: f.owner, email: f.email(f.owner) }),
        expect.objectContaining({ userId: f.viewer, email: f.email(f.viewer) }),
      ]),
    );
    const members = await accountMembers(em, f.accountId);
    expect(members).toHaveLength(2);
    expect(members).toEqual(
      expect.arrayContaining([
        { userId: f.owner, role: 'owner', isPrimary: false },
        { userId: f.viewer, role: 'viewer', isPrimary: false },
      ]),
    );
    expect(await memberContacts(em, f.homeId)).toMatchObject([
      { userId: f.guest, email: f.email() },
    ]);
  });
});
