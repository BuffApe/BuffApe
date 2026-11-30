import { uuidv7 } from '@buffcore/db';
import { onSignup } from '@buffcore/modules/identity';
import { drainJobs, member } from '@buffcore/modules/testing';
import { type Actor, runAction } from '@buffcore/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Affiliate, Ledger, Link, Seller } from './entity.ts';
import { commission, recordCommission } from './ledger.ts';
import { COOKIE, referralOf, tokenOf, WINDOW } from './links.ts';
import { deleteAffiliates, exportAffiliates } from './privacy.ts';
import { assignSeller, monthsAfter } from './sellers.ts';
import { affiliatesSettings } from './settings.ts';
import { actAs, base, create, event, line, MINIMAL, owner, post, setup } from './test/app.ts';

describe('affiliates in a product', () => {
  let t: Awaited<ReturnType<typeof create>>;
  let id: string;
  let code: string;
  const em = () => t.app.orm.em.fork();
  const get = (url: string, as: Actor = owner) =>
    t.server.inject({ url: `${base}${url}`, headers: actAs(as) });
  beforeAll(async () => {
    t = await create();
    ({ id, code } = await setup(t));
  });
  afterAll(() => t?.close());

  it('counts clicks, issues a host-only HttpOnly cookie and refuses outside redirects', async () => {
    const res = await t.server.inject(`/v1/ext/affiliates/links/${code}?to=/pricing`);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${t.app.env.APE_APP_URL}/pricing`);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['set-cookie']).toMatch(/HttpOnly; SameSite=Lax; Max-Age=7776000/);
    expect(res.headers['set-cookie']).not.toContain('Domain=');
    expect((await em().findOneOrFail(Link, { code })).clicks).toBe(1);
    for (const target of [
      'https://outside.example/',
      '//outside.example',
      '/\\outside.example',
      '/\n/evil',
    ]) {
      expect(
        (await t.server.inject(`/v1/ext/affiliates/links/${code}?to=${encodeURIComponent(target)}`))
          .statusCode,
      ).toBe(400);
    }
    expect((await em().findOneOrFail(Link, { code })).clicks).toBe(1);
    expect((await t.server.inject('/v1/ext/affiliates/links/missingcode')).statusCode).toBe(404);
    expect((await t.server.inject(`/v1/ext/affiliates/links/${code}`)).statusCode).toBe(302);
    expect((await t.server.inject('/health')).statusCode).toBe(200);
  });

  it('sets the last click at actual sign-up once; repeat sign-up cannot reassign an account', async () => {
    const second = await setup(t);
    const clicked = await t.server.inject(`/v1/ext/affiliates/links/${second.code}`);
    const cookie = String(clicked.headers['set-cookie']).split(';')[0] ?? '';
    const signup = (value: string) =>
      t.server.inject({
        method: 'POST',
        url: '/v1/sign-up',
        payload: {
          name: 'Pat Example',
          email: 'referred@example.test',
          password: 'a-long-password',
        },
        headers: { cookie: value },
      });
    expect((await signup(cookie)).statusCode).toBe(200);
    const [account] = await em().execute<{ account_id: string }[]>(
      'select m.account_id from account_members m join users u on u.id=m.user_id where u.email=?',
      ['referred@example.test'],
    );
    const seller = await em().findOneOrFail(Seller, { accountId: account?.account_id });
    expect(seller.affiliateId).toBe(second.id);
    expect(seller.linkId).toBe((await em().findOneOrFail(Link, { code: second.code })).id);
    await signup(`${COOKIE}=${tokenOf(t.app, code, Date.now())}`);
    expect((await em().findOneOrFail(Seller, { id: seller.id })).affiliateId).toBe(second.id);
    await expect(assignSeller(t.app.ctx(), seller.accountId, id, new Date())).rejects.toMatchObject(
      {
        code: 'conflict',
        messageKey: 'affiliates.errors.sellerExists',
      },
    );
    expect(await em().count(Seller, { accountId: seller.accountId })).toBe(1);
    expect((await em().findOneOrFail(Seller, { id: seller.id })).affiliateId).toBe(second.id);
  });

  it('ignores expired, future, tampered, missing and closed links at sign-up', async () => {
    const at = new Date();
    for (const cookie of [
      '',
      'bad',
      tokenOf(t.app, code, +at - WINDOW - 1),
      tokenOf(t.app, code, +at + 1),
      `${tokenOf(t.app, code, +at)}x`,
      tokenOf(t.app, 'missingcode', +at),
    ]) {
      const accountId = uuidv7();
      await onSignup.call(t.app, t.app.ctx(), {
        accountId,
        userId: uuidv7(),
        at,
        cookies: { [COOKIE]: cookie },
      });
      expect(await em().count(Seller, { accountId })).toBe(0);
    }
    const closed = await setup(t);
    await post(t, `/affiliates/${closed.id}/close`);
    expect((await t.server.inject(`/v1/ext/affiliates/links/${closed.code}`)).statusCode).toBe(404);
    const accountId = uuidv7();
    await onSignup.call(t.app, t.app.ctx(), {
      accountId,
      userId: uuidv7(),
      at,
      cookies: { [COOKIE]: tokenOf(t.app, closed.code, +at) },
    });
    expect(await em().count(Seller, { accountId })).toBe(0);
    expect(referralOf(t.app, tokenOf(t.app, code, +at - WINDOW), at)).toBe(code);
  });

  it('registers a client once and freezes the published terms for its lifetime', async () => {
    expect(
      (await post(t, `/affiliates/${id}/clients`, { accountId: MINIMAL.account.id })).statusCode,
    ).toBe(200);
    const seller = await em().findOneOrFail(Seller, { accountId: MINIMAL.account.id });
    expect(seller.rates).toEqual({ plan: 1250, seat: 1000 });
    const duplicate = await post(t, `/affiliates/${id}/clients`, { accountId: MINIMAL.account.id });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().message).toBe('This account already has a seller of record.');
    expect((await post(t, `/affiliates/${id}/clients`, { accountId: uuidv7() })).statusCode).toBe(
      404,
    );
    await em().execute('update affiliates_terms set rates = \'{"plan":9999}\'');
    expect((await em().findOneOrFail(Seller, { id: seller.id })).rates.plan).toBe(1250);
  });

  it('accrues collected net, ignores zero and ineligible lines, and reverses net refunds with corrections', async () => {
    const ctx = t.app.ctx();
    const paid = await line(ctx, 10003);
    await event(ctx, paid, 10003);
    await drainJobs(t.app);
    expect((await em().findOneOrFail(Ledger, { lineId: paid })).amount).toBe(1250);
    const zero = await line(ctx, 0);
    const noSeller = await line(ctx, 5000, 'plan', uuidv7());
    const tooLate = await line(ctx, 5000, 'plan', MINIMAL.account.id, new Date('2100-01-01'));
    for (const [key, amount] of [
      [zero, 0],
      [noSeller, 5000],
      [tooLate, 5000],
    ] as const)
      await event(ctx, key, amount);
    await drainJobs(t.app);
    expect(await em().count(Ledger, { lineId: { $in: [zero, noSeller, tooLate] } })).toBe(0);
    await event(ctx, paid, 4000, true);
    await event(ctx, paid, -1, true);
    await event(ctx, paid, 6004, true);
    await drainJobs(t.app);
    const rows = await em().find(Ledger, { lineId: paid }, { orderBy: { id: 'asc' } });
    expect(rows.map((r) => r.net)).toEqual([10003, -4000, 1, -6004]);
    expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBe(0);
    const replay = {
      id: rows[1]?.eventId ?? '',
      name: 'payments.line_refunded',
      at: new Date().toISOString(),
      subject: null,
      props: { lineId: paid, amount: 4000, currency: 'usd' },
    };
    await Promise.all([
      recordCommission(t.app.ctx(), replay),
      recordCommission(t.app.ctx(), replay),
    ]);
    expect(await em().count(Ledger, { lineId: paid })).toBe(4);
    await event(ctx, paid, 10003);
    await drainJobs(t.app);
    expect(await em().count(Ledger, { lineId: paid, kind: 'paid' })).toBe(1);
  });

  it('totals by line type and currency and exports a localized CSV for the Owner', async () => {
    const ctx = t.app.ctx();
    const seat = await line(ctx, 5000, 'seat');
    // Test the configured custom type through the subscriber without changing payments' declaration.
    await recordCommission(ctx, {
      id: uuidv7(),
      name: 'payments.line_paid',
      at: new Date().toISOString(),
      subject: null,
      props: { lineId: seat, amount: 5000, currency: 'usd', lineType: 'seat' },
    });
    const month = new Date().toISOString().slice(0, 7);
    const res = await get(`/affiliates/${id}/statement?month=${month}`);
    expect(res.statusCode).toBe(200);
    expect(res.json().rows).toEqual([
      {
        affiliateId: id,
        lineType: 'plan',
        currency: 'usd',
        accrued: 1250,
        reversed: 1250,
        total: 0,
      },
      { affiliateId: id, lineType: 'seat', currency: 'usd', accrued: 500, reversed: 0, total: 500 },
    ]);
    expect((await get(`/payouts/export?month=${month}`)).json().csv).toContain(
      `"${id}","${month}","usd","500"`,
    );
    const spanish = await t.server.inject({
      url: `${base}/payouts/export?month=${month}`,
      headers: { ...actAs(owner), 'accept-language': 'es' },
    });
    expect(spanish.json().csv).toContain('"Afiliado"');
    const audits = await em().execute<{ action: string }[]>(
      "select action from audit_log where action = 'affiliates.get_statement'",
    );
    expect(audits.length).toBeGreaterThan(0);
  });

  it('keeps money and payout approval closed to members, support, machines and agents', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const actors: Actor[] = [
      member,
      { ...owner, roles: ['support'] },
      { kind: 'client', id: 'machine', roles: ['owner'], via: 'api-key', credentialId: 'machine' },
      { kind: 'agent', id: 'agent' },
      { ...owner, via: 'mcp', credentialId: 'mcp' },
    ];
    for (const actor of actors) {
      expect((await get(`/affiliates/${id}/statement?month=${month}`, actor)).statusCode).toBe(403);
      expect((await get(`/payouts/export?month=${month}`, actor)).statusCode).toBe(403);
      expect(
        (await post(t, `/affiliates/${id}/payouts`, { month, currency: 'usd' }, actor)).statusCode,
      ).toBe(403);
      await expect(
        runAction({ ...t.app.ctx(), actor }, 'affiliates.export_payouts', { query: { month } }),
      ).rejects.toMatchObject({ code: 'forbidden' });
    }
    const silent = await post(t, `/affiliates/${id}/payouts`, { month, currency: 'usd' });
    expect(silent.statusCode).toBe(409);
    expect(silent.json().messageKey).toBe('affiliates.errors.silent');
    expect((await t.server.inject('/v1/ext/affiliates/statement')).statusCode).toBe(404);
    expect((await get('/payouts/export?month=2026-13')).statusCode).toBe(400);
  });

  it('asks first for every offered human action, even with contact explicitly let out', async () => {
    const machine: Actor = {
      kind: 'client',
      id: 'machine',
      roles: ['owner'],
      via: 'api-key',
      credentialId: 'machine',
    };
    const calls = [
      ['create_affiliate', { body: { email: 'new@example.test' } }],
      ['close_affiliate', { params: { affiliateId: id } }],
      ['create_link', { params: { affiliateId: id }, body: { placement: 'email' } }],
      ['publish_terms', {}],
      ['register_client', { params: { affiliateId: id }, body: { accountId: uuidv7() } }],
    ] as const;
    for (const actor of [machine, { kind: 'agent', id: 'agent' } as Actor]) {
      for (const [action, input] of calls) {
        const result = await runAction({ ...t.app.ctx(), actor }, `affiliates.${action}`, input);
        expect(result).toHaveProperty('waiting');
      }
    }
    expect((await em().findOneOrFail(Affiliate, { id })).closedAt).toBeNull();
  });

  it('exports account data and removes identity links while preserving books amounts', async () => {
    const account = {
      accountId: MINIMAL.account.id,
      userIds: [MINIMAL.member.id],
      emails: [],
      subjects: {},
      anonymousId: uuidv7(),
    };
    const exported = (await exportAffiliates(t.app.ctx(), account)).json ?? {};
    expect(exported['affiliates/sellers.json']).toEqual([
      { referred: true, referredAt: expect.any(String) },
    ]);
    expect(exported['affiliates/ledger.json']).toEqual([]);
    expect(JSON.stringify(exported)).not.toMatch(/"(?:amount|rate|rates|affiliateId)":/);
    expect(JSON.stringify(exported)).not.toContain(id);
    const before = await em().find(Ledger, {});
    await deleteAffiliates(t.app.ctx(), account);
    expect(await em().count(Seller, { accountId: account.accountId })).toBe(0);
    expect(await em().count(Ledger, { accountId: account.accountId })).toBe(0);
    expect((await em().find(Ledger, {})).map((r) => r.amount)).toEqual(before.map((r) => r.amount));
    const affiliate = { ...account, accountId: uuidv7(), emails: ['seller@example.test'] };
    const own = ((await exportAffiliates(t.app.ctx(), affiliate)).json ?? {}) as Record<
      string,
      Record<string, unknown>[]
    >;
    expect(own['affiliates/records.json']?.length).toBeGreaterThan(0);
    expect(own['affiliates/ledger.json']).toHaveLength(5);
    expect(own['affiliates/ledger.json']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ affiliateId: id, amount: 500, rate: 1000 }),
      ]),
    );
    expect(own['affiliates/ledger.json']?.every((r) => r.accountId === null)).toBe(true);
    await deleteAffiliates(t.app.ctx(), affiliate);
    expect(await em().count(Affiliate, { email: 'seller@example.test' })).toBe(0);
    expect(await em().count(Ledger, { affiliateId: id })).toBe(0);
  });
});

it('uses exact rounding and clamped UTC calendar months; defaults to silent mode', () => {
  expect(commission(4, 1250)).toBe(1);
  expect(commission(-4, 1250)).toBe(-1);
  expect(commission(2_147_483_647, 9999)).toBe(2_147_268_899);
  expect(monthsAfter(new Date('2024-01-31T12:30:00Z'), 1).toISOString()).toBe(
    '2024-02-29T12:30:00.000Z',
  );
  expect(affiliatesSettings.parse({}).silent).toBe(true);
  expect(affiliatesSettings.safeParse({ landingPath: 'https://outside.example' }).success).toBe(
    false,
  );
});
