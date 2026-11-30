import { marksFor, migrateUp, revertModule, runSeeds, uuidv7 } from '@buffcore/db';
import { Consent } from '@buffcore/modules/consent';
import { AccountMember, MINIMAL } from '@buffcore/modules/identity';
import { onDeleteAccount, onExportAccount } from '@buffcore/modules/privacy';
import { redact } from '@buffcore/server';
import { actAs, createTestApp, drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import product from '../../../buffcore.config.ts';
import { playgroundModules } from '../../app.ts';
import { closeFounder, founderApp, ownerHeaders } from '../../evals/founder-app.ts';
import { campaignMail } from '../../evals/founder-outcome.ts';
import { IntakeAnswer } from './entity.ts';
import { exampleBody, RESPONDENTS } from './example.ts';
import { CAMPAIGN } from './send.ts';

const machine = actAs({
  kind: 'operator',
  id: MINIMAL.owner.id,
  roles: ['owner'],
  via: 'mcp',
  credentialId: 'ao6-module-test',
});
const memberHeaders = (userId: string, accountId: string) =>
  actAs({ kind: 'member', id: userId, accountIds: [accountId] });
const firstRespondent = RESPONDENTS[0];

describe('the playground intake form', () => {
  let t: Awaited<ReturnType<typeof founderApp>>;
  beforeAll(async () => {
    t = await founderApp();
  });
  afterAll(async () => {
    if (t) await closeFounder(t);
  });

  it('seeds once, translates its question and filters and paginates real answers', async () => {
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    expect(await t.app.orm.em.fork().count(IntakeAnswer, {})).toBe(5);
    for (const frequency of ['weekly', 'monthly', 'rarely']) {
      const result = await t.server.inject({
        url: `/v1/admin/intake/answers?frequency=${frequency}`,
        headers: ownerHeaders,
      });
      expect(result.statusCode).toBe(200);
      expect(result.json().items.map((r: { frequency: string }) => r.frequency)).toEqual(
        RESPONDENTS.filter((r) => r.frequency === frequency).map(() => frequency),
      );
    }
    const first = await t.server.inject({
      url: '/v1/admin/intake/answers?limit=1',
      headers: { ...ownerHeaders, 'accept-language': 'es' },
    });
    expect(first.json().question).toBe('¿Con qué frecuencia harías un pedido?');
    expect(first.json().items).toHaveLength(1);
    const next = await t.server.inject({
      url: `/v1/admin/intake/answers?limit=1&cursor=${first.json().nextCursor}`,
      headers: ownerHeaders,
    });
    expect(next.json().items[0].id).not.toBe(first.json().items[0].id);
    const contacts = await t.server.inject({
      url: '/v1/admin/intake/answers?frequency=weekly',
      headers: ownerHeaders,
    });
    expect(contacts.json().items).toContainEqual(
      expect.objectContaining({
        intakeMemberName: 'Sample weekly',
        intakeMemberAddress: `${firstRespondent.userId}@example.test`,
      }),
    );
    expect(marksFor('IntakeAnswer')).toEqual({
      intakeMemberName: 'contact',
      intakeMemberAddress: 'contact',
    });
    expect(redact(contacts.json().items[0])).toMatchObject({
      intakeMemberName: '[redacted]',
      intakeMemberAddress: '[redacted]',
    });
  });

  it('checks roles, input, audited reads and both machine data gates', async () => {
    const read = '/v1/admin/intake/answers';
    expect((await t.server.inject({ url: read })).statusCode).toBe(401);
    expect(
      (
        await t.server.inject({
          url: read,
          headers: memberHeaders(MINIMAL.member.id, MINIMAL.account.id),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await t.server.inject({
          url: read,
          headers: actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] }),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await t.server.inject({ url: `${read}?frequency=daily`, headers: ownerHeaders })).statusCode,
    ).toBe(400);
    expect(
      (
        await t.server.inject({
          method: 'POST',
          url: '/v1/admin/intake/email',
          headers: ownerHeaders,
          payload: { ...exampleBody(), recipients: [] },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await t.server.inject({
          method: 'POST',
          url: '/v1/admin/intake/email',
          headers: actAs({ kind: 'operator', id: MINIMAL.owner.id, roles: ['support'] }),
          payload: exampleBody(),
        })
      ).statusCode,
    ).toBe(403);
    const audit = await t.app.orm.em
      .fork()
      .execute<{ action: string }[]>('select action from audit_log where action = ?', [
        'intake.list_answers',
      ]);
    expect(audit.length).toBeGreaterThan(0);
    const closed = { ...product, connect: { allowOut: [] } };
    const blocked = await createTestApp({ modules: playgroundModules(closed), product: closed });
    try {
      expect((await blocked.server.inject({ url: read, headers: machine })).statusCode).toBe(403);
      expect(
        (
          await blocked.server.inject({
            method: 'POST',
            url: '/v1/admin/intake/email',
            headers: machine,
            payload: exampleBody(),
          })
        ).statusCode,
      ).toBe(403);
    } finally {
      await closeFounder(blocked);
    }
  });

  it('a machine and an agent ask first, and approval checks current personal consent and preferences', async () => {
    const pending = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/intake/email',
      headers: machine,
      payload: {
        ...exampleBody(),
        recipients: [
          ...RESPONDENTS.filter((r) => r.frequency === 'weekly').map((r) => r.userId),
          firstRespondent.userId,
          uuidv7(),
        ],
      },
    });
    expect(pending.statusCode, pending.body).toBe(202);
    const agent = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/intake/email',
      headers: actAs({ kind: 'agent', id: 'intake-test' }),
      payload: exampleBody(),
    });
    expect(agent.statusCode, agent.body).toBe(202);
    expect(campaignMail(t)).toHaveLength(0);
    const em = t.app.orm.em.fork();
    const consent = await em.findOneOrFail(Consent, {
      accountId: firstRespondent.accountId,
      kind: 'intake_email',
    });
    const withdrawn = await t.server.inject({
      method: 'POST',
      url: `/v1/consents/${consent.id}/withdraw`,
      headers: memberHeaders(firstRespondent.userId, firstRespondent.accountId),
    });
    expect(withdrawn.statusCode, withdrawn.body).toBe(200);
    const [second] = RESPONDENTS.filter(
      (r) => r.userId !== firstRespondent.userId && r.frequency === 'weekly' && r.agreed,
    );
    if (!second) throw new Error('Missing synthetic respondent');
    const off = await t.server.inject({
      method: 'PUT',
      url: '/v1/notifications/settings',
      headers: memberHeaders(second.userId, second.accountId),
      payload: { off: { [CAMPAIGN]: ['email'] }, quietHours: null },
    });
    expect(off.statusCode, off.body).toBe(200);
    const approved = await t.server.inject({
      method: 'POST',
      url: `/v1/admin/approvals/${pending.json().waiting.itemId}/approve`,
      headers: ownerHeaders,
      payload: {},
    });
    expect(approved.statusCode, approved.body).toBe(200);
    await drainJobs(t.app);
    expect(campaignMail(t)).toHaveLength(0);
    // Restore preferences; another person's consent never opts the first respondent back in.
    await t.server.inject({
      method: 'PUT',
      url: '/v1/notifications/settings',
      headers: memberHeaders(second.userId, second.accountId),
      payload: { off: {}, quietHours: null },
    });
    const send = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/intake/email',
      headers: ownerHeaders,
      payload: {
        ...exampleBody(),
        recipients: [firstRespondent.userId, second.userId, second.userId],
      },
    });
    expect(send.json()).toEqual({ reached: [second.userId] });
    await drainJobs(t.app);
    expect(campaignMail(t)).toHaveLength(1);
    await em.nativeDelete(AccountMember, { userId: second.userId, accountId: second.accountId });
    const gone = await t.server.inject({
      method: 'POST',
      url: '/v1/admin/intake/email',
      headers: ownerHeaders,
      payload: exampleBody(),
    });
    expect(gone.json()).toEqual({ reached: [] });
  });

  it('exports and deletes only the account answers, and round-trips its migration', async () => {
    const ctx = t.app.ctx();
    const account = {
      accountId: firstRespondent.accountId,
      userIds: [firstRespondent.userId],
      subjects: {},
    };
    const exports = await onExportAccount.call(t.app, ctx, account);
    const own = exports.flatMap(
      (part) => (part.json?.['intake/answers.json'] ?? []) as { userId: string }[],
    );
    expect(own).toHaveLength(1);
    expect(own[0]?.userId).toBe(firstRespondent.userId);
    await onDeleteAccount.call(t.app, ctx, { ...account, anonymousId: uuidv7() });
    expect(await t.app.orm.em.fork().count(IntakeAnswer, { accountId: account.accountId })).toBe(0);
    expect(await t.app.orm.em.fork().count(IntakeAnswer, {})).toBe(4);
    const set = t.app.migrationSets().find((s) => s.module === 'intake');
    if (!set) throw new Error('Missing intake migration');
    const em = t.app.orm.em.fork();
    expect(await revertModule(em, set)).toEqual(['intake/0001-init']);
    expect(await migrateUp(em, [set])).toEqual(['intake/0001-init']);
    expect(await em.count(IntakeAnswer, {})).toBe(0);
    // Exercise a read when identity has deleted the respondent already.
    em.create(IntakeAnswer, { accountId: uuidv7(), userId: uuidv7(), frequency: 'rarely' });
    await em.flush();
    expect(
      (await t.server.inject({ url: '/v1/admin/intake/answers', headers: ownerHeaders })).json()
        .items,
    ).toEqual([]);
  });
});
