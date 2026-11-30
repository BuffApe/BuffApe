import { uuidv7 } from '@buffcore/db';
import type { EventDelivery } from '@buffcore/modules/events';
import { onSignup } from '@buffcore/modules/identity';
import { member } from '@buffcore/modules/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Affiliate, Ledger, Link, Payout, Seller, Terms } from './entity.ts';
import { recordCommission } from './ledger.ts';
import { COOKIE, countClick, referralOf, tokenOf } from './links.ts';
import { assignSeller } from './sellers.ts';
import { approve, payoutTotals, statement } from './statements.ts';
import { base, create, line, MINIMAL, post, setup } from './test/app.ts';

describe('affiliate money and attribution edges', () => {
  let t: Awaited<ReturnType<typeof create>>;
  let id: string;
  let code: string;
  const em = () => t.app.orm.em.fork();
  const month = new Date().toISOString().slice(0, 7);
  beforeAll(async () => {
    t = await create(false);
    ({ id, code } = await setup(t));
  });
  afterAll(() => t?.close());
  const delivery = (lineId: string, amount: number, refund = false): EventDelivery => ({
    id: uuidv7(),
    name: refund ? 'payments.line_refunded' : 'payments.line_paid',
    at: new Date().toISOString(),
    subject: null,
    props: { lineId, amount, currency: 'usd' },
  });

  it('has no attribution until terms are published; missing accounts and affiliates are refused', async () => {
    const terms = await em().find(Terms, {});
    await em().nativeDelete(Terms, {});
    const accountId = uuidv7();
    await onSignup.call(t.app, t.app.ctx(), {
      accountId,
      userId: uuidv7(),
      at: new Date(),
      cookies: { [COOKIE]: tokenOf(t.app, code, Date.now()) },
    });
    expect(await em().count(Seller, {})).toBe(0);
    await expect(assignSeller(t.app.ctx(), accountId, id, new Date())).rejects.toMatchObject({
      messageKey: 'affiliates.errors.terms',
    });
    const ctx = t.app.ctx();
    for (const row of terms) ctx.em.create(Terms, { ...row });
    await ctx.em.flush();
    expect(
      (await post(t, '/affiliates', { email: 'nobody@example.test', accountId })).statusCode,
    ).toBe(404);
    expect(
      (await post(t, `/affiliates/${uuidv7()}/links`, { placement: 'email' })).statusCode,
    ).toBe(404);
    const missing = await line(ctx, 1000, 'plan', accountId);
    await recordCommission(ctx, delivery(missing, 1000, true));
    await recordCommission(ctx, delivery(uuidv7(), 1000));
    expect(await em().count(Ledger, {})).toBe(0);
  });

  it('accepts the precise window and rejects malformed signatures; HTTPS cookies are Secure', async () => {
    const at = new Date();
    const valid = tokenOf(t.app, code, +at);
    expect(referralOf(t.app, valid, at)).toBe(code);
    for (const token of [
      valid.replace(code, '?'),
      `${valid}.extra`,
      `${code}.x.bad`,
      `${code}.${+at}.x`,
      'a'.repeat(181),
    ]) {
      expect(referralOf(t.app, token, at)).toBeNull();
    }
    const original = t.app.env.APE_APP_URL;
    t.app.env.APE_APP_URL = 'https://app.example.test';
    try {
      expect((await countClick(t.app.ctx(), code)).cookie).toContain('; Secure');
      await expect(countClick(t.app.ctx(), code, '//outside.example')).rejects.toMatchObject({
        code: 'bad_request',
      });
    } finally {
      t.app.env.APE_APP_URL = original;
    }
  });

  it('backfills an accrual when a refund is delivered first, then ignores paid and refund replays', async () => {
    await post(t, `/affiliates/${id}/clients`, { accountId: MINIMAL.account.id });
    const ctx = t.app.ctx();
    const key = await line(ctx, 5);
    const refund = delivery(key, 1, true);
    await recordCommission(ctx, refund);
    await recordCommission(ctx, delivery(key, 5));
    await Promise.all([
      recordCommission(t.app.ctx(), refund),
      recordCommission(t.app.ctx(), refund),
    ]);
    expect(await em().count(Ledger, { lineId: key })).toBe(2);
    await recordCommission(ctx, delivery(key, 1, true));
    await recordCommission(ctx, delivery(key, 3, true));
    const rows = await em().find(Ledger, { lineId: key });
    expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(0);
    expect(rows.reduce((sum, row) => sum + row.net, 0)).toBe(0);
  });

  it('excludes earnings before attribution, at expiry, or after closure; unknown rates earn zero', async () => {
    const ctx = t.app.ctx();
    const seller = await em().findOneOrFail(Seller, { accountId: MINIMAL.account.id });
    for (const at of [new Date(+seller.since - 1), seller.until]) {
      const key = await line(ctx, 1000, 'plan', MINIMAL.account.id, at);
      await recordCommission(ctx, delivery(key, 1000));
      expect(await em().count(Ledger, { lineId: key })).toBe(0);
    }
    const unpriced = await line(ctx, 1000, 'hosting');
    await recordCommission(ctx, delivery(unpriced, 1000));
    expect((await em().findOneOrFail(Ledger, { lineId: unpriced })).amount).toBe(0);
    const accountId = uuidv7();
    await assignSeller(ctx, accountId, id, new Date());
    const key = await line(ctx, 1000, 'plan', accountId);
    await post(t, `/affiliates/${id}/close`);
    await em().nativeUpdate(Affiliate, { id }, { closedAt: new Date(Date.now() - 60_000) });
    await recordCommission(t.app.ctx(), delivery(key, 1000));
    expect(await em().count(Ledger, { lineId: key })).toBe(0);
    await em().nativeUpdate(Affiliate, { id }, { closedAt: null });
  });

  it('separates currencies and UTC months, approves once, and refuses people without Owner', async () => {
    const ctx = t.app.ctx();
    const key = await line(ctx, 8000);
    await recordCommission(ctx, delivery(key, 8000));
    const eur = await line(ctx, 4000);
    await em().execute("update payments_payment_lines set currency = 'eur' where id = ?", [eur]);
    await recordCommission(ctx, delivery(eur, 4000));
    expect((await payoutTotals(ctx, month)).filter((row) => row.affiliateId === id)).toEqual([
      { affiliateId: id, currency: 'eur', amount: 500 },
      { affiliateId: id, currency: 'usd', amount: 1000 },
    ]);
    expect(await statement(ctx, '2000-01', id)).toEqual([]);
    const route = `/affiliates/${id}/payouts`;
    expect((await post(t, route, { month, currency: 'usd' })).statusCode).toBe(200);
    expect((await post(t, route, { month, currency: 'usd' })).statusCode).toBe(409);
    expect(await em().count(Payout, {})).toBe(1);
    expect((await post(t, route, { month, currency: 'gbp' })).statusCode).toBe(400);
    await expect(approve({ ...ctx, actor: member }, id, month, 'usd')).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect((await t.server.inject(`${base}/payouts/export?month=${month}`)).statusCode).toBe(401);
    expect((await em().findOneOrFail(Link, { code })).placement).toBe('badge-web');
  });
});
