import { route, zId } from '@buffcore/contracts';
import { migrateDown, migrateUp, uuidv7 } from '@buffcore/db';
import type { Ctx, PrivacyExport } from '@buffcore/server';
import { defineModule, handle, runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { AccountInvite } from './account-invite-entity.ts';
import { acceptInvite, inviteMember, listAccountInvites, revokeInvite } from './account-invites.ts';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { type MembershipChange, onMembershipChanged } from './membership-points.ts';
import { identityPrivacy } from './privacy.ts';
import { holdsRight } from './rights.ts';
import { type MemberFixture, memberFixture } from './test/member-fixture.ts';
import { accountRoles, projects } from './test/projects.ts';
import { jar, mailService, testMail } from './testing.ts';

const readPart = route({
  method: 'GET',
  path: '/v1/invite-test-parts/:partId',
  params: z.object({ partId: zId }),
  response: z.object({ id: zId }),
  part: { type: 'project', param: 'partId' },
  name: 'read_part',
});

describe('account invitations: every door and the life of a token', () => {
  let t: TestApp;
  let f: MemberFixture;
  let changes: MembershipChange[] = [];
  let failHook = false;
  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            ...accountRoles,
            builder: [...accountRoles.builder, 'observer.read_part'],
            manager: [
              'identity.invite_member',
              'identity.revoke_invite',
              'identity.remove_part_rights',
            ],
          },
        }),
        audit,
        projects,
        testMail,
        defineModule({
          key: 'observer',
          description: 'Test membership hooks',
          routes: [handle(readPart, async ({ params }) => ({ id: params.partId }))],
          contributes: [
            onMembershipChanged.add(async (_ctx, change) => {
              if (failHook) throw new Error('test rollback');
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
    failHook = false;
    mailService.down = false;
    mailService.errors.length = 0;
  });
  afterAll(async () => {
    await closeAuth(t.app);
    await t?.close();
  });

  it('accepts part-only role keys with no account role and no rights on another part', async () => {
    const sent = await f.call('POST', '/invites', f.input(), f.manager);
    expect(sent.statusCode).toBe(200);
    expect(sent.json().emailSent).toBe(true);
    expect(sent.json()).toMatchObject({ role: null, scope: { part: f.part, rights: ['builder'] } });
    const token = f.token();
    const row = await t.app.orm.em.fork().findOneOrFail(AccountInvite, { id: sent.json().id });
    expect(row.inviteTokenHash).not.toBe(token);
    expect(JSON.stringify(sent.json())).not.toContain(token);
    expect(t.app.outbox.at(-1)?.subject).toBe('Tu invitación a test');
    const accepted = await t.server.inject({
      method: 'POST',
      url: '/v1/account-invites/accept',
      payload: { token },
      headers: actAs(await f.actor(f.guest)),
    });
    expect(accepted.json()).toEqual({ ok: true });
    expect(await f.membership(f.guest)).toMatchObject({
      role: '',
      isPrimary: false,
      rights: [{ gives: 'builder', part: f.part }],
    });
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.part)).toBe(true);
    expect(await holdsRight(await f.ctx(f.guest), 'projects.start_change', f.otherPart)).toBe(
      false,
    );
    expect(await holdsRight(await f.ctx(f.guest), 'projects.go_live', f.part)).toBe(false);
    expect(
      await holdsRight(await f.ctx(f.guest), 'identity.list_rights', {
        type: 'account',
        id: f.accountId,
      }),
    ).toBe(false);
    const me = await t.server.inject({ url: '/v1/me', headers: actAs(await f.actor(f.guest)) });
    expect(me.json().accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: f.homeId, role: 'owner', isPrimary: true }),
        expect.objectContaining({ id: f.accountId, role: '', can: [] }),
      ]),
    );
    const attempt = async (part: { id: string }) =>
      t.server.inject({
        method: 'POST',
        url: `/v1/projects/${part.id}/changes`,
        headers: actAs(await f.actor(f.guest)),
      });
    expect((await attempt(f.part)).statusCode).toBe(200);
    expect((await attempt(f.otherPart)).statusCode).toBe(403);
    const open = async (id: string) =>
      t.server.inject({
        url: `/v1/invite-test-parts/${id}`,
        headers: actAs(await f.actor(f.guest)),
      });
    expect((await open(f.part.id)).json()).toEqual({ id: f.part.id });
    expect((await open(f.otherPart.id)).statusCode).toBe(403);
    expect((await open(f.elsewhere.id)).statusCode).toBe(403);
    expect((await f.call('GET', '/rights', undefined, f.guest)).statusCode).toBe(403);
  });

  it.each([false, true])('accepts an account role with extra part rights: %s', async (extra) => {
    await inviteMember(
      await f.ctx(),
      f.accountId,
      f.input({
        role: 'viewer',
        scope: extra ? { part: f.part, rights: ['builder', 'builder'] } : undefined,
      }),
    );
    await acceptInvite(await f.ctx(f.guest), f.token());
    expect(await f.membership(f.guest)).toMatchObject({
      role: 'viewer',
      rights: extra ? [{ gives: 'builder', part: f.part }] : [],
    });
  });

  it('lets an invited person sign up free, sign in, and keep their own primary account', async () => {
    const email = `${uuidv7()}@example.test`;
    await inviteMember(await f.ctx(), f.accountId, f.input({ email }));
    const token = t.app.outbox.findLast((m) => m.to === email)?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
    expect(token).toBeDefined();
    const cookies = jar();
    const post = async (url: string, payload: object) => {
      const res = await t.server.inject({
        method: 'POST',
        url,
        payload,
        headers: { origin: 'http://localhost:4302', cookie: cookies.header() },
      });
      cookies.take(res.headers['set-cookie']);
      return res;
    };
    expect(
      (
        await post('/v1/sign-up', {
          name: 'New Person',
          email,
          password: 'synthetic-river-password-123',
        })
      ).statusCode,
    ).toBe(200);
    const otp = await vi.waitFor(() => {
      const code = t.app.outbox
        .findLast((m) => m.to === email && m.template === 'emails.signInCode')
        ?.text.match(/\b\d{6}\b/)?.[0];
      if (!code) throw new Error('Waiting for fake confirmation email');
      return code;
    });
    expect((await post('/v1/auth/email-otp/verify-email', { email, otp })).statusCode).toBe(200);
    expect(
      (await post('/v1/auth/sign-in/email', { email, password: 'synthetic-river-password-123' }))
        .statusCode,
    ).toBe(200);
    expect((await post('/v1/account-invites/accept', { token })).json()).toEqual({ ok: true });
    const me = await t.server.inject({ url: '/v1/me', headers: { cookie: cookies.header() } });
    expect(me.json().accounts).toHaveLength(2);
    expect(me.json().accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'owner', isPrimary: true }),
        expect.objectContaining({ id: f.accountId, role: '', isPrimary: false, can: [] }),
      ]),
    );
  });

  it('requires the matching signed-in email and permits a token exactly once, even concurrently', async () => {
    await inviteMember(await f.ctx(), f.accountId, f.input({ email: f.email().toUpperCase() }));
    const token = f.token();
    await expect(acceptInvite(await f.ctx(f.stranger), token)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(await f.membership(f.stranger)).toBeNull();
    await expect(acceptInvite(await f.ctx(uuidv7()), token)).rejects.toMatchObject({
      code: 'forbidden',
    });
    const attempts = await Promise.allSettled([
      acceptInvite(await f.ctx(f.guest), token),
      acceptInvite(await f.ctx(f.guest), token),
    ]);
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((a) => a.status === 'rejected')).toHaveLength(1);
    await expect(acceptInvite(await f.ctx(f.guest), token)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
    expect(changes.filter((c) => c.step === 'accept_invite')).toHaveLength(1);
  });

  it('refuses expired, revoked, unknown and malformed tokens without adding a member', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    const token = f.token();
    await t.app.orm.em
      .fork()
      .nativeUpdate(AccountInvite, { id: sent.id }, { expiresAt: new Date(Date.now() - 1) });
    for (const value of [token, '0'.repeat(64), 'bad']) {
      await expect(acceptInvite(await f.ctx(f.guest), value)).rejects.toMatchObject({
        code: 'invite_invalid',
      });
    }
    expect(await f.membership(f.guest)).toBeNull();
    expect(await listAccountInvites(await f.ctx(), f.accountId)).toEqual([]);
    await expect(revokeInvite(await f.ctx(), f.accountId, sent.id)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
  });

  it('only the inviter or an account Owner with the scope right revokes', async () => {
    const sent = await inviteMember(await f.ctx(f.manager), f.accountId, f.input());
    const token = f.token();
    await f.rights(f.viewer, '', [{ gives: 'manager', part: f.part }]);
    await expect(revokeInvite(await f.ctx(f.viewer), f.accountId, sent.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(
      (await f.call('POST', `/invites/${sent.id}/revoke`, undefined, f.manager)).json(),
    ).toEqual({ ok: true });
    await expect(acceptInvite(await f.ctx(f.guest), token)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
    await expect(revokeInvite(await f.ctx(f.manager), f.accountId, sent.id)).rejects.toMatchObject({
      code: 'invite_invalid',
    });
    const next = await inviteMember(await f.ctx(f.manager), f.accountId, f.input());
    await revokeInvite(await f.ctx(), f.accountId, next.id);
    expect(changes.filter((c) => c.step === 'revoke_invite').map((c) => c.inviteId)).toEqual([
      sent.id,
      next.id,
    ]);
    const audits = await t.app.orm.em
      .fork()
      .find(AuditLog, { objectId: f.accountId, action: 'identity.revoke_invite' });
    expect(audits).toHaveLength(2);
    await expect(revokeInvite(await f.ctx(), f.accountId, uuidv7())).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('rechecks current invitation and revocation rights, account membership and scope', async () => {
    await expect(inviteMember(await f.ctx(f.viewer), f.accountId, f.input())).rejects.toMatchObject(
      {
        code: 'forbidden',
      },
    );
    await expect(
      inviteMember(await f.ctx(f.stranger), f.accountId, f.input()),
    ).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      inviteMember(await f.ctx(f.manager), f.accountId, f.input({ role: 'viewer' })),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      inviteMember(
        await f.ctx(f.manager),
        f.accountId,
        f.input({ scope: { part: f.otherPart, rights: ['builder'] } }),
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    const stale = await f.ctx(f.manager, { accountIds: [], rightsOnlyAccountIds: [] });
    await expect(inviteMember(stale, f.accountId, f.input())).rejects.toMatchObject({
      code: 'forbidden',
    });
    const sent = await inviteMember(await f.ctx(f.manager), f.accountId, f.input());
    await f.rights(f.manager, '', [{ gives: 'identity.invite_member', part: f.part }]);
    await expect(revokeInvite(await f.ctx(f.manager), f.accountId, sent.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('reports failed email delivery while keeping the committed invite pending and revocable', async () => {
    mailService.down = true;
    const sent = await f.call('POST', '/invites', f.input());
    expect(sent.statusCode).toBe(200);
    expect(sent.json()).toMatchObject({ emailSent: false, acceptedAt: null, revokedAt: null });
    expect(mailService.errors).toHaveLength(1);
    expect(String(mailService.errors[0])).toBe('Error: Invitation email delivery failed');
    const pending = await listAccountInvites(await f.ctx(), f.accountId);
    expect(pending).toEqual([expect.objectContaining({ id: sent.json().id })]);
    const row = await t.app.orm.em.fork().findOneOrFail(AccountInvite, { id: sent.json().id });
    expect(row.acceptedAt).toBeNull();
    expect(row.revokedAt).toBeNull();
    expect((await f.call('POST', `/invites/${row.id}/revoke`)).json()).toEqual({ ok: true });
    expect(
      (await t.app.orm.em.fork().findOneOrFail(AccountInvite, row.id)).revokedAt,
    ).not.toBeNull();
  });

  it('validates grants, expiry and registered parts for HTTP and direct callers', async () => {
    for (const input of [
      f.input({ scope: undefined }),
      f.input({ role: 'unknown' }),
      f.input({ expiresAt: new Date(0).toISOString() }),
      f.input({ email: 'bad' }),
      f.input({ role: 'viewer', scope: { part: f.elsewhere, rights: ['builder'] } }),
      f.input({ scope: { part: f.part, rights: ['unknown'] } }),
      f.input({ scope: { part: { type: 'account', id: f.accountId }, rights: ['builder'] } }),
    ]) {
      await expect(inviteMember(await f.ctx(), f.accountId, input)).rejects.toMatchObject({
        code: 'validation_failed',
      });
    }
    expect((await f.call('POST', '/invites', f.input({ email: 'bad' }))).statusCode).toBe(400);
    await expect(inviteMember(await f.ctx(), uuidv7(), f.input())).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('never overwrites an existing membership, and revalidates a grant at acceptance', async () => {
    await expect(
      inviteMember(await f.ctx(), f.accountId, f.input({ email: f.email(f.viewer) })),
    ).rejects.toMatchObject({ code: 'already_member' });
    await inviteMember(await f.ctx(), f.accountId, f.input());
    const token = f.token();
    await f.rights(f.guest, 'viewer', []);
    await expect(acceptInvite(await f.ctx(f.guest), token)).rejects.toMatchObject({
      code: 'already_member',
    });
    await t.app.orm.em
      .fork()
      .nativeDelete(AccountMember, { accountId: f.accountId, userId: f.guest });
    await t.app.orm.em
      .fork()
      .nativeUpdate(
        AccountInvite,
        { accountId: f.accountId },
        { scope: { part: f.elsewhere, rights: ['builder'] } },
      );
    await expect(acceptInvite(await f.ctx(f.guest), token)).rejects.toMatchObject({
      code: 'validation_failed',
    });
  });

  it('lists pending invites only in a scope the caller can invite into, never tokens', async () => {
    await inviteMember(await f.ctx(), f.accountId, f.input());
    await inviteMember(await f.ctx(), f.accountId, f.input({ role: 'viewer' }));
    const all = await f.call('GET', '/invites');
    expect(all.json().items).toHaveLength(2);
    const first = (await f.call('GET', '/invites?limit=1')).json();
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBe(first.items[0].id);
    const next = (await f.call('GET', `/invites?limit=1&cursor=${first.nextCursor}`)).json();
    expect(next.items).toHaveLength(1);
    expect(next.items[0].id).not.toBe(first.items[0].id);
    expect(next.nextCursor).toBeNull();
    expect(JSON.stringify(all.json())).not.toContain('inviteTokenHash');
    const scoped = await f.call(
      'GET',
      `/invites?partType=project&partId=${f.part.id}`,
      undefined,
      f.manager,
    );
    expect(scoped.json().items).toHaveLength(1);
    expect((await f.call('GET', '/invites', undefined, f.manager)).statusCode).toBe(403);
    expect(
      (await f.call('GET', '/invites?partType=project', undefined, f.manager)).statusCode,
    ).toBe(400);
    await expect(listAccountInvites(await f.ctx(), f.accountId, f.elsewhere)).rejects.toMatchObject(
      {
        code: 'validation_failed',
      },
    );
  });

  it('audits and notifies each successful step, without contacts or credentials', async () => {
    const sent = await inviteMember(await f.ctx(), f.accountId, f.input());
    await acceptInvite(await f.ctx(f.guest), f.token());
    const rows = await t.app.orm.em
      .fork()
      .find(AuditLog, { objectId: f.accountId }, { orderBy: { at: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(['identity.invite_member', 'identity.accept_invite']);
    expect(rows.map((r) => r.actorId)).toEqual([f.owner, f.guest]);
    expect(changes).toEqual([
      { step: 'invite_member', accountId: f.accountId, inviteId: sent.id, part: f.part },
      {
        step: 'accept_invite',
        accountId: f.accountId,
        inviteId: sent.id,
        userId: f.guest,
        memberId: f.guest,
      },
    ]);
    expect(JSON.stringify([rows, changes])).not.toMatch(/@example|inviteTokenHash|[a-f0-9]{64}/);
  });

  it('rolls the write back if a product hook fails', async () => {
    failHook = true;
    await expect(inviteMember(await f.ctx(), f.accountId, f.input())).rejects.toThrow(
      'test rollback',
    );
    expect(await t.app.orm.em.fork().count(AccountInvite, { accountId: f.accountId })).toBe(0);
    expect(await t.app.orm.em.fork().count(AuditLog, { objectId: f.accountId })).toBe(0);
  });

  it('keeps invitations private in exports and deletes them with the account', async () => {
    await inviteMember(await f.ctx(), f.accountId, f.input());
    const exporter = identityPrivacy[0];
    if (!exporter || !('answer' in exporter)) throw new Error('Missing export hook');
    const exported = await (
      exporter.answer as (ctx: Ctx, input: { accountId: string }) => Promise<PrivacyExport>
    )(await f.ctx(), {
      accountId: f.accountId,
    });
    expect(exported.json?.['identity/invites.json']).toHaveLength(1);
    expect(JSON.stringify(exported)).not.toContain('inviteTokenHash');
    const deleter = identityPrivacy[1];
    if (!deleter || !('answer' in deleter)) throw new Error('Missing delete hook');
    await (
      deleter.answer as (
        ctx: Ctx,
        input: { accountId: string; userIds: string[] },
      ) => Promise<unknown>
    )(await f.ctx(), {
      accountId: f.accountId,
      userIds: [],
    });
    expect(await t.app.orm.em.fork().count(AccountInvite, { accountId: f.accountId })).toBe(0);
  });

  it('is callable through runAction, and closed to anonymous people and machine doors', async () => {
    const sent = await runAction(await f.ctx(), 'identity.invite_member', {
      params: { accountId: f.accountId },
      body: f.input(),
    });
    expect(sent).toMatchObject({ accountId: f.accountId });
    await expect(
      inviteMember(t.app.ctx({ actor: null }), f.accountId, f.input()),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    for (const actor of [
      await f.actor(f.owner, { via: 'mcp' }),
      { kind: 'system', id: 'system' } as const,
      await f.actor(f.owner, { preview: {} }),
    ]) {
      await expect(
        inviteMember(t.app.ctx({ actor }), f.accountId, f.input()),
      ).rejects.toMatchObject({ code: 'forbidden' });
      await expect(acceptInvite(t.app.ctx({ actor }), f.token())).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(revokeInvite(t.app.ctx({ actor }), f.accountId, uuidv7())).rejects.toMatchObject(
        { code: 'forbidden' },
      );
    }
    expect(
      (
        await t.server.inject({
          method: 'POST',
          url: `/v1/accounts/${f.accountId}/invites`,
          payload: f.input(),
        })
      ).statusCode,
    ).toBe(401);
  });

  it('returns invitation errors in the requested language', async () => {
    const response = await t.server.inject({
      method: 'POST',
      url: '/v1/account-invites/accept',
      payload: { token: '0'.repeat(64) },
      headers: { ...actAs(await f.actor(f.guest)), 'accept-language': 'es' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      messageKey: 'identity.errors.inviteInvalid',
      message: 'Esta invitación ha caducado, se ha revocado o ya se ha aceptado.',
    });
  });

  it('round-trips the new migration up, down and up', async () => {
    const only = await createTestApp({ modules: [identityModule()] });
    try {
      const em = only.app.orm.em.fork();
      const columns = () =>
        em.execute(
          'select column_name, data_type from information_schema.columns where table_name = ? order by column_name',
          ['account_invites'],
        );
      const before = await columns();
      expect(before).toHaveLength(12);
      // Migrations after the one under test come off first, and go back on after it.
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0009-sign-in-devices');
      expect(await migrateDown(em, only.app.migrationSets())).toBe(
        'identity/0008-seed-sign-in-method',
      );
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0007-invite-validity');
      expect(await columns()).toEqual(before.filter((c) => c.column_name !== 'validity_ms'));
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0006-part-offers');
      expect(await migrateDown(em, only.app.migrationSets())).toBe('identity/0005-account-invites');
      expect(await columns()).toEqual([]);
      expect(await migrateUp(em, only.app.migrationSets())).toEqual([
        'identity/0005-account-invites',
        'identity/0006-part-offers',
        'identity/0007-invite-validity',
        'identity/0008-seed-sign-in-method',
        'identity/0009-sign-in-devices',
      ]);
      expect(await columns()).toEqual(before);
      expect(await only.app.orm.schema.getUpdateSchemaSQL({ wrap: false, dropTables: false })).toBe(
        '',
      );
    } finally {
      await closeAuth(only.app);
      await only.close();
    }
  });
});
