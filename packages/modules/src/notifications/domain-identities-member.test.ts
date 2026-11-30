import { inspect } from 'node:util';
import { defineProduct } from '@buffcore/config';
import { runSeeds } from '@buffcore/db';
import * as notifications from '@buffcore/modules/notifications';
import type { Actor, AppError, Ctx } from '@buffcore/server';
import { createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeAuth } from '../identity/auth.ts';
import { Account, AccountMember, User } from '../identity/entities.ts';
import { MINIMAL } from '../identity/seeds.ts';
import { buffcoreModules } from '../index.ts';
import { setFields, turnOff, turnOn } from '../ops/services-admin.ts';
import { DOMAIN, FIELDS, sesIdentities, tenantArn } from './test/domain-identities.ts';

const {
  checkDomainIdentity,
  checkMemberDomainIdentity,
  createDomainIdentity,
  createMemberDomainIdentity,
  removeDomainIdentity,
  removeMemberDomainIdentity,
} = notifications;
const ACCOUNT = MINIMAL.account.id;
const OTHER = '01928c6e-0000-7000-8000-000000000020';
const OTHER_MEMBER = '01928c6e-0000-7000-8000-000000000003';
const MEMBER = MINIMAL.member.id;
const owner: Actor = { kind: 'operator', id: MINIMAL.owner.id, roles: ['owner'] };
const member: Actor = { kind: 'member', id: MEMBER, accountIds: [ACCOUNT] };
const product = defineProduct({
  name: 'test',
  buffcore: '0.8.26',
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
});

const refusal = (reason: string) => ({ messageKey: `notifications.ses.identity.${reason}` });

describe('domain identities in a member session', () => {
  vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

  const { http, identities, state } = sesIdentities();
  let t: TestApp;
  const ctx = (actor: Actor | null = member) => t.app.ctx({ actor });
  const auditRows = () =>
    t.app.orm.em.fork().execute<Record<string, unknown>[]>(
      `select actor_id, action, object_type, object_id, detail from audit_log
       where action like 'notifications.%'`,
    );

  beforeAll(async () => {
    t = await createTestApp({ modules: buffcoreModules(product), product, http });
    const em = t.app.orm.em.fork();
    await runSeeds(em, 'minimal', t.app.seedSets(), t.app);
    await em.nativeUpdate(
      AccountMember,
      { accountId: ACCOUNT, userId: MEMBER },
      { role: 'writer' },
    );
    em.create(Account, { id: OTHER, displayId: 'OTHER', kind: 'personal' });
    em.create(User, {
      id: OTHER_MEMBER,
      name: 'Other member',
      email: 'other@example.test',
      emailVerified: true,
    });
    em.create(AccountMember, { accountId: OTHER, userId: OTHER_MEMBER, role: 'writer' });
    await em.flush();
    await setFields(ctx(owner), 'ses', FIELDS);
    await turnOn(ctx(owner), 'ses');
  });

  afterAll(async () => {
    if (!t) return;
    try {
      await closeAuth(t.app);
    } finally {
      await t.close();
    }
  });

  beforeEach(async () => {
    identities.clear();
    http.calls.length = 0;
    state.createFailure = state.readFailure = state.removeFailure = undefined;
    state.echoed = '';
    await t.app.orm.em.fork().execute("delete from audit_log where action like 'notifications.%'");
  });

  async function expectForbidden(c: Ctx) {
    const before = http.calls.length;
    await expect(createMemberDomainIdentity(c, DOMAIN)).rejects.toMatchObject(forbidden);
    await expect(checkMemberDomainIdentity(c, DOMAIN)).rejects.toMatchObject(forbidden);
    await expect(removeMemberDomainIdentity(c, DOMAIN)).rejects.toMatchObject(forbidden);
    expect(http.calls).toHaveLength(before);
    expect(await auditRows()).toEqual([]);
  }

  const forbidden = { code: 'forbidden', status: 403, details: undefined };

  it('exports the Owner and member functions through the notifications package entry', () => {
    expect(
      Object.keys(notifications)
        .filter((name) => /DomainIdentity|IdentityForAccount/.test(name))
        .sort(),
    ).toEqual([
      'checkDomainIdentity',
      'checkMemberDomainIdentity',
      'createDomainIdentity',
      'createMemberDomainIdentity',
      'removeDomainIdentity',
      'removeMemberDomainIdentity',
    ]);
  });

  it('creates, checks and removes for an ordinary member, with the same answers as the Owner', async () => {
    const c = ctx();
    const options = { mailFrom: 'mail' };
    const made = await createMemberDomainIdentity(c, DOMAIN, options);
    expect(made).toEqual(await createDomainIdentity(ctx(owner), ACCOUNT, DOMAIN, options));
    expect(made.records.map((record) => record.type)).toEqual(['CNAME', 'MX', 'TXT']);
    const status = await checkMemberDomainIdentity(c, DOMAIN);
    expect(status).toEqual(await checkDomainIdentity(ctx(owner), ACCOUNT, DOMAIN));
    expect(status).toEqual({ status: 'pending', missing: ['dkim', 'mailFrom'] });
    await expect(removeMemberDomainIdentity(c, DOMAIN)).resolves.toBeUndefined();
    expect(identities.has(DOMAIN)).toBe(false);
    await createDomainIdentity(ctx(owner), ACCOUNT, DOMAIN);
    await expect(removeDomainIdentity(ctx(owner), ACCOUNT, DOMAIN)).resolves.toBeUndefined();
    expect(identities.has(DOMAIN)).toBe(false);

    const expectedRow = (action: string, personId: string, detail: object) => ({
      actor_id: personId,
      action: `notifications.${action}_domain_identity`,
      object_type: 'domain_identity',
      object_id: DOMAIN,
      detail,
    });
    const rows = await auditRows();
    const detail = { accountId: ACCOUNT, domain: DOMAIN };
    expect(rows).toHaveLength(5);
    expect(rows).toEqual(
      expect.arrayContaining([
        expectedRow('create', MEMBER, { ...detail, memberId: MEMBER }),
        expectedRow('remove', MEMBER, { ...detail, memberId: MEMBER }),
        expectedRow('create', owner.id, detail),
        expectedRow('remove', owner.id, detail),
      ]),
    );
  });

  it('honors the selected account when it is a current membership', async () => {
    const em = t.app.orm.em.fork();
    em.create(AccountMember, { accountId: OTHER, userId: MEMBER, role: 'writer' });
    await em.flush();
    try {
      const c = ctx({ ...member, accountIds: [ACCOUNT, OTHER], actingAccountId: OTHER });
      await createMemberDomainIdentity(c, DOMAIN);
      expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${OTHER}`);
    } finally {
      await em.nativeDelete(AccountMember, { accountId: OTHER, userId: MEMBER });
    }
  });

  it('accepts a signed-in operator who is also an account member', async () => {
    const em = t.app.orm.em.fork();
    const where = { accountId: OTHER, userId: owner.id };
    em.create(AccountMember, { ...where, role: 'writer' });
    await em.flush();
    try {
      const c = ctx({ ...owner, accountIds: [OTHER] });
      await createMemberDomainIdentity(c, DOMAIN);
      expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${OTHER}`);
    } finally {
      await em.nativeDelete(AccountMember, where);
    }
  });

  it('cannot create a domain another account already owns', async () => {
    identities.set(DOMAIN, { tenant: `bc-${OTHER}` });
    await expect(createMemberDomainIdentity(ctx(), DOMAIN)).rejects.toMatchObject(refusal('taken'));
    expect(identities.get(DOMAIN)).toEqual({ tenant: `bc-${OTHER}` });
    expect(await auditRows()).toEqual([]);
  });

  it('cannot check a domain another account owns', async () => {
    identities.set(DOMAIN, { tenant: `bc-${OTHER}` });
    await expect(checkMemberDomainIdentity(ctx(), DOMAIN)).rejects.toMatchObject(
      refusal('notFound'),
    );
    expect(http.calls.some((call) => call.method === 'GET')).toBe(false);
  });

  it('cannot remove a domain another account owns', async () => {
    identities.set(DOMAIN, { tenant: `bc-${OTHER}` });
    await expect(removeMemberDomainIdentity(ctx(), DOMAIN)).rejects.toMatchObject(
      refusal('notFound'),
    );
    expect(identities.has(DOMAIN)).toBe(true);
    expect(await auditRows()).toEqual([]);
  });

  it('ignores a path account, an extra option and extra arguments across all three calls', async () => {
    const c = { ...ctx(), pathAccountId: OTHER };
    const options = { mailFrom: 'mail', accountId: OTHER };
    await createMemberDomainIdentity(c, DOMAIN, options);
    expect(identities.get(DOMAIN)?.tenant).toBe(`bc-${ACCOUNT}`);
    expect(await Reflect.apply(checkMemberDomainIdentity, null, [c, DOMAIN, OTHER])).toMatchObject({
      status: 'pending',
    });
    await Reflect.apply(removeMemberDomainIdentity, null, [c, DOMAIN, OTHER]);
    expect(identities.has(DOMAIN)).toBe(false);
  });

  it.each<[string, Actor | null]>([
    ['an API key acting for the member', { ...member, via: 'api-key' }],
    ['another machine door acting for the member', { ...member, via: 'mcp' }],
    ['a preview', { ...member, preview: {} }],
    ['an unfinished two-factor sign-in', { ...member, needsTwoFactor: true }],
    ['a console operator without an account', owner],
    ['a session with an invalid account', { ...member, accountIds: ['invalid'] }],
    ['an anonymous call', null],
    ['a system actor carrying an account', { ...member, kind: 'system' }],
    ['an account the caller does not belong to', { ...member, actingAccountId: OTHER }],
    [
      'a caller carrying only a grant to a part',
      { ...member, accountIds: [], rightsOnlyAccountIds: [ACCOUNT] },
    ],
  ])('refuses %s before calling SES', async (_label, actor) => {
    await expectForbidden(ctx(actor));
  });

  it.each<[string, Partial<Ctx>]>([
    [
      'a flow',
      { flow: { flowId: 'flow', activationId: 'activation', runId: 'run', name: 'name' } },
    ],
    ['a job', { job: { name: 'job', key: 'key' } }],
  ])('refuses a member actor replayed by %s', async (_label, patch) => {
    await expectForbidden({ ...ctx(), ...patch });
  });

  it('lets a member action that was asked first run after approval, as the member who asked', async () => {
    const c = { ...ctx(), approval: { itemId: 'item', action: 'action', approvedBy: owner.id } };
    await expect(createMemberDomainIdentity(c, DOMAIN)).resolves.toMatchObject({ domain: DOMAIN });
    await expect(removeMemberDomainIdentity(c, DOMAIN)).resolves.toBeUndefined();
  });

  it('refuses a stale session after the membership is removed', async () => {
    const c = ctx();
    const where = { accountId: ACCOUNT, userId: MEMBER };
    await c.em.findOneOrFail(AccountMember, where);
    const em = t.app.orm.em.fork();
    await em.nativeDelete(AccountMember, where);
    try {
      await expectForbidden(c);
    } finally {
      em.create(AccountMember, { ...where, role: 'writer', isPrimary: true });
      await em.flush();
    }
  });

  it('refuses a stale session after the membership is reduced to single rights', async () => {
    const c = ctx();
    const where = { accountId: ACCOUNT, userId: MEMBER };
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(AccountMember, where, { role: '' });
    try {
      await expectForbidden(c);
    } finally {
      await em.nativeUpdate(AccountMember, where, { role: 'writer' });
    }
  });

  it('refuses a stale session for an account awaiting deletion', async () => {
    const c = ctx();
    const em = t.app.orm.em.fork();
    await em.nativeUpdate(Account, ACCOUNT, { deletedAt: new Date() });
    try {
      await expectForbidden(c);
    } finally {
      await em.nativeUpdate(Account, ACCOUNT, { deletedAt: null });
    }
  });

  it('keeps validation, overlapping-domain checks and the account cap', async () => {
    const c = ctx();
    await expect(createMemberDomainIdentity(c, 'Shop.test')).rejects.toMatchObject(
      refusal('domain'),
    );
    await expect(createMemberDomainIdentity(c, DOMAIN, { mailFrom: 'a.b' })).rejects.toMatchObject(
      refusal('mailFrom'),
    );
    await expect(createMemberDomainIdentity(c, 'example.test')).rejects.toMatchObject(
      refusal('own'),
    );
    await expect(createMemberDomainIdentity(c, 'sub.example.test')).rejects.toMatchObject(
      refusal('overlap'),
    );
    identities.set(DOMAIN, { tenant: `bc-${OTHER}` });
    await expect(createMemberDomainIdentity(c, 'sub.shop.test')).rejects.toMatchObject(
      refusal('overlap'),
    );
    identities.set('sub.other.test', { tenant: `bc-${OTHER}` });
    await expect(createMemberDomainIdentity(c, 'other.test')).rejects.toMatchObject(
      refusal('overlap'),
    );
    for (let i = 0; i < 20; i++) identities.set(`domain${i}.test`, { tenant: `bc-${ACCOUNT}` });
    await expect(createMemberDomainIdentity(c, 'overflow.test')).rejects.toMatchObject(
      refusal('limit'),
    );
  });

  it('refuses to remove a verified domain', async () => {
    identities.set(DOMAIN, { tenant: `bc-${ACCOUNT}`, verified: true });
    await expect(removeMemberDomainIdentity(ctx(), DOMAIN)).rejects.toMatchObject(
      refusal('verified'),
    );
    expect(identities.has(DOMAIN)).toBe(true);
  });

  it('refuses plainly when SES is off', async () => {
    await turnOff(ctx(owner), 'ses');
    try {
      const c = ctx();
      await expect(createMemberDomainIdentity(c, DOMAIN)).rejects.toMatchObject(refusal('off'));
      await expect(checkMemberDomainIdentity(c, DOMAIN)).rejects.toMatchObject(refusal('off'));
      await expect(removeMemberDomainIdentity(c, DOMAIN)).rejects.toMatchObject(refusal('off'));
      expect(http.calls).toEqual([]);
    } finally {
      await turnOn(ctx(owner), 'ses');
    }
  });

  it('uses the server key without exposing it, the secret or a tenant ARN in answers, errors, audit or logs', async () => {
    const c = ctx();
    const lines: unknown[][] = [];
    const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;
    const spies = [c.log, t.app.log].flatMap((log) =>
      levels.map((level) =>
        vi.spyOn(log, level).mockImplementation((...args: unknown[]) => {
          lines.push(args);
        }),
      ),
    );
    try {
      const secrets = [
        FIELDS.accessKeyId,
        FIELDS.secretAccessKey,
        tenantArn(ACCOUNT),
        tenantArn(OTHER),
      ];
      const made = await createMemberDomainIdentity(c, DOMAIN);
      const status = await checkMemberDomainIdentity(c, DOMAIN);
      expect(http.calls[0]?.headers?.authorization).toContain(`Credential=${FIELDS.accessKeyId}/`);
      state.echoed = secrets.join(' ');
      state.createFailure = 'LimitExceededException';
      const quota = await createMemberDomainIdentity(c, 'quota.test').catch((e: AppError) => e);
      const quotaKey = 'notifications.ses.identity.quota';
      expect(quota).toMatchObject({ messageKey: quotaKey, code: 'conflict', status: 409 });
      expect(c.t(quotaKey)).toContain('has reached its limit on tenants or identities');
      state.readFailure = 'ThrottlingException';
      const checkError = await checkMemberDomainIdentity(c, DOMAIN).catch((e: unknown) => e);
      expect(checkError).toMatchObject(refusal('failed'));
      state.readFailure = undefined;
      state.removeFailure = 'AccessDeniedException';
      const removeError = await removeMemberDomainIdentity(c, DOMAIN).catch((e: unknown) => e);
      expect(removeError).toMatchObject(refusal('failed'));
      state.removeFailure = undefined;
      const removed = await removeMemberDomainIdentity(c, DOMAIN);
      const output = inspect(
        { made, status, removed, quota, checkError, removeError, audit: await auditRows(), lines },
        { depth: Infinity },
      );
      for (const secret of secrets) expect(output).not.toContain(secret);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
