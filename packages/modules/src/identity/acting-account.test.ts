import { route, zId } from '@buffcore/contracts';
import { runSeeds, uuidv7 } from '@buffcore/db';
import { AppError, callerAccountId, can, defineModule, handle, runAction } from '@buffcore/server';
import { actAs, createTestApp, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AuditLog } from '../audit/entities.ts';
import audit from '../audit/manifest.ts';
import { closeAuth } from './auth.ts';
import { AccountMember } from './entities.ts';
import { identityModule } from './manifest.ts';
import { holdingOf } from './rights.ts';
import { MINIMAL } from './seeds.ts';
import { carriedAccounts, signedInWithin } from './service.ts';
import { memberFixture } from './test/member-fixture.ts';
import { jar } from './testing.ts';

const useAccount = route({
  method: 'GET',
  path: '/v1/acting-account',
  audit: 'sensitive-read',
  actors: ['kiosk'],
  mcp: true,
  name: 'use_account',
  query: z.object({ valid: z.literal('yes').optional() }),
  response: z.object({
    accountId: zId.nullable(),
    recentSignIn: z.boolean(),
    allowed: z.boolean(),
  }),
});
const readAccount = route({
  method: 'GET',
  path: '/v1/acting-account/:accountId',
  audit: 'sensitive-read',
  part: { type: 'account', param: 'accountId' },
  params: z.object({ accountId: zId }),
  response: z.object({ accountId: zId, allowed: z.boolean() }),
  name: 'read_account',
});
const nestedRead = route({
  method: 'GET',
  path: '/v1/nested-read',
  name: 'nested_read',
  audit: 'sensitive-read',
  query: z.object({ deny: z.string().optional() }),
  response: z.object({ accountId: zId.nullable() }),
});
const probe = defineModule({
  key: 'probe',
  description: 'Test which account a request uses.',
  routes: [
    handle(nestedRead, async ({ query }, ctx) => {
      if (query.deny) throw new AppError('forbidden');
      return { accountId: callerAccountId(ctx) ?? null };
    }),
    handle(
      {
        ...nestedRead,
        path: '/v1/outer-read/:accountId',
        params: readAccount.params,
        name: 'outer_read',
      },
      async ({ params, query }, ctx) => {
        if (!ctx.actor?.accountIds?.includes(params.accountId)) throw new AppError('forbidden');
        try {
          return nestedRead.response.parse(await runAction(ctx, nestedRead, { query }));
        } finally {
          await ctx.app.hooks.call('server.audit', ctx, {
            action: 'probe.outer_explicit',
            result: 'ok',
          });
        }
      },
    ),
    handle(useAccount, async (_input, ctx) => ({
      accountId: callerAccountId(ctx) ?? null,
      recentSignIn: signedInWithin(ctx, 10),
      allowed: await can(ctx, 'probe.read_account'),
    })),
    handle(readAccount, async ({ params }, ctx) => {
      await ctx.app.hooks.call('server.audit', ctx, {
        action: 'probe.explicit_path',
        result: 'ok',
        detail: { count: 1 },
      });
      return { ...params, allowed: await can(ctx, 'probe.read_account') };
    }),
    handle({ ...readAccount, method: 'POST', name: 'write_path_account' }, async ({ params }) => ({
      ...params,
      allowed: true,
    })),
    handle(
      route({
        method: 'POST',
        path: useAccount.path,
        name: 'write_account',
        response: useAccount.response,
      }),
      async (_input, ctx) => ({
        accountId: callerAccountId(ctx) ?? null,
        recentSignIn: signedInWithin(ctx, 10),
        allowed: await can(ctx, 'probe.read_account'),
      }),
    ),
    handle({ ...useAccount, path: '/v1/denied-account', name: 'deny_account' }, async () => {
      throw new AppError('forbidden');
    }),
    handle(
      route({
        method: 'GET',
        path: '/v1/explicit-account',
        name: 'explicit_account',
        response: useAccount.response,
      }),
      async (_input, ctx) => {
        await ctx.app.hooks.call('server.audit', ctx, {
          action: 'probe.explicit',
          result: 'ok',
          detail: { count: 1 },
        });
        return { accountId: callerAccountId(ctx) ?? null, recentSignIn: true, allowed: true };
      },
    ),
  ],
});

describe('acting account', () => {
  let t: TestApp;
  let f: Awaited<ReturnType<typeof memberFixture>>;
  let session: Record<string, string>;
  const header = (accountId: string) => ({ 'x-account-id': accountId });
  const use = (headers: Record<string, string | string[]>, url = '/v1/acting-account') =>
    t.server.inject({ url, headers });
  const audits = (action: string) => t.app.orm.em.fork().find(AuditLog, { action });

  beforeAll(async () => {
    t = await createTestApp({
      modules: [
        identityModule({
          accountRoles: {
            editor: [
              'probe.use_account',
              'probe.write_account',
              'probe.deny_account',
              'probe.explicit_account',
            ],
          },
        }),
        audit,
        probe,
      ],
    });
    f = await memberFixture(t);
    await runSeeds(t.app.orm.em.fork(), 'minimal', t.app.seedSets(), t.app);
    await f.rights(MINIMAL.member.id, 'editor', []);
    const cookies = jar();
    const signedIn = await t.server.inject({
      method: 'POST',
      url: '/v1/auth/sign-in/email',
      headers: { origin: t.app.env.APE_APP_URL },
      payload: { email: MINIMAL.member.email, password: MINIMAL.member.password },
    });
    expect(signedIn.statusCode, signedIn.body).toBe(200);
    cookies.take(signedIn.headers['set-cookie']);
    session = { cookie: cookies.header() };
  });

  afterAll(async () => {
    if (t) await closeAuth(t.app);
    await t?.close();
  });

  it('uses the selected membership for this request and keeps the default on the next', async () => {
    const onB = await use({ ...session, ...header(f.accountId) });
    expect(onB.json()).toEqual({ accountId: f.accountId, recentSignIn: true, allowed: false });
    const onA = await use(session);
    expect(onA.json()).toEqual({
      accountId: MINIMAL.account.id,
      recentSignIn: true,
      allowed: true,
    });
    expect(await audits('probe.use_account')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ result: 'ok', detail: { accountId: f.accountId } }),
        expect.objectContaining({ result: 'ok', detail: null }),
      ]),
    );
  });

  it('chooses the same lowest membership ID for sessions and member credentials on tied dates', async () => {
    const em = t.app.orm.em.fork();
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const shared = { userId: f.stranger, role: 'viewer', createdAt };
    // Insert the higher membership ID first, so insertion order differs from ID order.
    em.create(AccountMember, {
      ...shared,
      accountId: f.accountId,
      id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4e',
    });
    em.create(AccountMember, {
      ...shared,
      accountId: f.otherId,
      id: '01928c6e-7b52-7cc4-9a51-0f4f2a1b3c4d',
    });
    await em.flush();
    expect
      .soft((await carriedAccounts(em, f.stranger)).accountIds)
      .toEqual([f.otherId, f.accountId]);
    expect(await holdingOf(t.app.ctx(), f.stranger, f.accountId, true)).toMatchObject({
      default_account_id: f.otherId,
    });
  });

  it('records the selected account on a refused call', async () => {
    const res = await use({ ...session, ...header(f.accountId) }, '/v1/denied-account');
    expect(res.statusCode).toBe(403);
    expect(await audits('probe.deny_account')).toMatchObject([
      { result: 'denied', detail: { accountId: f.accountId } },
    ]);
  });

  it('keeps the outer account out of successful and denied nested audit rows', async () => {
    const path = `/v1/outer-read/${f.accountId}`;
    expect((await use(session, path)).json()).toEqual({ accountId: MINIMAL.account.id });
    expect((await use(session, `${path}?deny=yes`)).statusCode).toBe(403);
    expect(await audits('probe.nested_read')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ result: 'ok', detail: null }),
        expect.objectContaining({ result: 'denied', detail: null }),
      ]),
    );
    expect(await audits('probe.outer_explicit')).toMatchObject([
      { detail: { accountId: f.accountId } },
      { detail: { accountId: f.accountId } },
    ]);
  });

  it('refuses to invite someone to a preset with implicit rights the inviter lacks', async () => {
    await f.rights(f.viewer, 'viewer', [{ gives: 'identity.invite_member' }]);
    const res = await f.call(
      'POST',
      '/invites',
      {
        email: f.email(),
        role: 'editor',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      f.viewer,
    );
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'forbidden' });
  });

  it('applies the same 400 audit policy with and without selection', async () => {
    const selected = { ...session, ...header(f.accountId) };
    expect((await use(session, '/v1/acting-account?valid=no')).statusCode).toBe(400);
    expect((await use(selected, '/v1/acting-account?valid=no')).statusCode).toBe(400);
    expect((await audits('probe.use_account')).filter((row) => row.result === 'error')).toEqual([]);
  });

  it('records a valid selection on explicit audit rows', async () => {
    const selected = { ...session, ...header(f.accountId) };
    expect((await use(selected, '/v1/explicit-account')).statusCode).toBe(200);
    expect(await audits('probe.explicit')).toMatchObject([
      { detail: { count: 1, accountId: f.accountId } },
    ]);
  });

  it('counts an invalid selection in the global rate limit and omits its audit account', async () => {
    const res = await use({ ...session, ...header('invalid') }, '/v1/denied-account');
    expect(res.statusCode).toBe(403);
    expect(res.headers['x-ratelimit-remaining']).toBeDefined();
    expect(await audits('probe.deny_account')).toContainEqual(
      expect.objectContaining({ result: 'denied', detail: null }),
    );
  });

  it('gives the same refusal for rights-only, foreign, unknown, malformed and repeated IDs', async () => {
    const asManager = actAs(await f.actor(f.manager));
    const candidates = [
      [asManager, f.accountId],
      [session, f.otherId],
      [session, uuidv7()],
      [session, 'malformed'],
      [session, ''],
      [session, [MINIMAL.account.id, f.accountId]],
      [session, [f.accountId, f.accountId]],
      [session, `${MINIMAL.account.id}, ${f.accountId}`],
    ] as const;
    for (const [actor, value] of candidates) {
      const res = await use({
        ...actor,
        'x-account-id': typeof value === 'string' ? value : [...value],
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({
        code: 'forbidden',
        messageKey: 'core.errors.forbidden',
        message: "You don't have access to this.",
        requestId: expect.any(String),
      });
    }
  });

  it('localizes the refusal and preserves the one-account default', async () => {
    const guest = actAs(await f.actor(f.guest, { locale: 'es' }));
    expect((await use(guest)).json().accountId).toBe(f.homeId);
    const res = await use({ ...guest, ...header(f.accountId) });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'forbidden', message: 'No tienes acceso a esto.' });
  });

  it('ignores malformed and valid-other selections on path routes, including for nested rights checks', async () => {
    const on = (accountId: string, actingIn?: string) =>
      t.server.inject({
        url: `/v1/acting-account/${accountId}`,
        headers: actingIn ? { ...session, ...header(actingIn) } : session,
      });
    for (const choice of [undefined, 'malformed', f.accountId]) {
      const res = await on(MINIMAL.account.id, choice);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ accountId: MINIMAL.account.id, allowed: true });
    }
    const denied = await on(f.accountId, MINIMAL.account.id);
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({ details: { right: 'probe.read_account' } });
    expect(await audits('probe.read_account')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ result: 'ok', detail: { accountId: MINIMAL.account.id } }),
        expect.objectContaining({ result: 'denied', detail: { accountId: f.accountId } }),
      ]),
    );
    expect(await audits('probe.explicit_path')).toMatchObject(
      Array.from({ length: 3 }, () => ({ detail: { count: 1, accountId: MINIMAL.account.id } })),
    );
  });

  it('refuses an operator with a selection and leaves one without a selection alone', async () => {
    const operator = actAs({
      kind: 'operator',
      id: MINIMAL.member.id,
      roles: ['owner'],
      accountIds: [MINIMAL.account.id],
    });
    expect((await use(operator)).json()).toMatchObject({
      accountId: MINIMAL.account.id,
      allowed: false,
    });
    expect((await use({ ...operator, ...header(MINIMAL.account.id) })).statusCode).toBe(403);
  });

  it('ignores the selection for added kinds and member machine credentials', async () => {
    const kiosk = actAs({ kind: 'kiosk', id: uuidv7(), accountId: f.homeId });
    expect((await use({ ...kiosk, ...header(f.accountId) })).json().accountId).toBe(f.homeId);
    for (const via of ['api-key', 'mcp'] as const) {
      const credential = actAs({
        kind: 'member',
        id: MINIMAL.member.id,
        accountIds: [MINIMAL.account.id],
        via,
      });
      expect((await use({ ...credential, ...header(f.accountId) })).json().accountId).toBe(
        MINIMAL.account.id,
      );
    }
  });

  it('does not replay a write across acting accounts', async () => {
    const keyed = { ...session, 'idempotency-key': 'same-write' };
    const write = (headers: Record<string, string>) =>
      t.server.inject({ method: 'POST', url: '/v1/acting-account', headers });
    expect((await write(keyed)).json().accountId).toBe(MINIMAL.account.id);
    const switched = await write({ ...keyed, ...header(f.accountId) });
    expect(switched.json().accountId).toBe(f.accountId);
    expect(switched.headers['idempotent-replay']).toBeUndefined();
    expect((await write({ ...keyed, ...header(f.accountId) })).headers['idempotent-replay']).toBe(
      'true',
    );
  });

  it('replays a write to the same path account when the header and default account change', async () => {
    const write = (accountId: string, headers = session) =>
      t.server.inject({
        method: 'POST',
        url: `/v1/acting-account/${MINIMAL.account.id}`,
        headers: { ...headers, ...header(accountId), 'idempotency-key': 'same-path-write' },
      });
    expect((await write(f.accountId)).statusCode).toBe(200);
    const reordered = await f.actor(MINIMAL.member.id, {
      accountIds: [f.accountId, MINIMAL.account.id],
    });
    const replay = await write('malformed', actAs(reordered));
    expect(replay.json()).toEqual({ accountId: MINIMAL.account.id, allowed: true });
    expect(replay.headers['idempotent-replay']).toBe('true');
  });

  it('allows the account header in CORS preflights', async () => {
    const res = await t.server.inject({
      method: 'OPTIONS',
      url: '/v1/acting-account',
      headers: {
        origin: t.app.env.APE_APP_URL,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'x-account-id, content-type',
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-headers']).toContain('x-account-id');
  });
});
