// @vitest-environment node
import { defineProduct } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import { type EventDelivery, validProps } from '@buffcore/modules/events';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  type TestApp,
} from '@buffcore/modules/testing';
import { type Actor, BUFFCORE_VERSION, type Ctx, resolveComposition } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LINE_TYPES, lineEvent } from './line-events.ts';
import { recordLines } from './lines.ts';
import payments, { deletePayments, exportPayments, paidLineOf, paidLinesOf } from './server.ts';
import { fakeStripe, price, TEST_KEY } from './test/fake-stripe.ts';

const accountId = MINIMAL.account.id;
const otherAccount = MINIMAL.owner.id;
const product = defineProduct({
  name: 'PaidLines',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
  },
});
const line = (id: string, amount: number, lookup = 'seats') => ({
  id,
  amount,
  currency: 'usd',
  pricing: { type: 'price_details', price_details: { price: `price_${lookup}` } },
  period: { start: 1_798_761_600, end: 1_801_440_000 },
});
const invoice = (
  id: string,
  lines: Record<string, unknown>[] = [line(`${id}_line`, 900)],
  status = 'paid',
  customer = 'cus_1',
) => ({
  id,
  customer,
  status,
  attempt_count: 1,
  amount_due: 900,
  amount_paid: Math.max(
    0,
    lines.reduce((sum, one) => sum + Number(one.amount), 0),
  ),
  total_taxes: [],
  currency: 'usd',
  status_transitions: { paid_at: 1_798_761_600 },
  lines: { data: lines, has_more: lines.length > 2 },
});

describe('paid bill lines from authenticated provider events', () => {
  let t: TestApp;
  const stripe = fakeStripe();
  const received: { lineId: string; accountId: string; actor: Actor | null }[] = [];
  const consumer = {
    name: 'payments.test_line_paid',
    on: 'payments.line_paid',
    async run(payload: unknown, ctx: Ctx) {
      const event = payload as EventDelivery;
      received.push({
        lineId: String(event.props.lineId),
        accountId: String(event.props.accountId),
        actor: ctx.actor,
      });
    },
  };
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const lines = (account = accountId) => paidLinesOf(t.app.orm.em.fork(), account);
  const events = (name = 'payments.line_paid') =>
    sql<{ props: Record<string, unknown> }>('select props from events where name = ? order by id', [
      name,
    ]);
  const deliver = async (signature?: string, payload: object = {}, as?: object, status = 200) => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/ext/payments/events',
      payload,
      headers: {
        ...(signature ? { 'stripe-signature': signature } : {}),
        ...(as ? actAs(as as never) : {}),
      },
    });
    expect(res.statusCode).toBe(status);
    await drainJobs(t.app);
  };
  const refund = (amount: number, chargeId = 'ch_1', intent = 'pi_1') => {
    stripe.charges.set(chargeId, {
      id: chargeId,
      payment_intent: intent,
      amount: 1000,
      amount_refunded: amount,
    });
    stripe.emit('charge.refunded', { id: chargeId });
  };
  const link = (id = 'inpay_1', intent = 'pi_1') =>
    stripe.invoicePayments.push({
      id,
      invoice: 'in_renewal',
      status: 'paid',
      payment: { type: 'payment_intent', payment_intent: intent },
    });

  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    stripe.prices.push(
      price('seats', 900, 'month'),
      price('cloud', 100, null),
      price('unmapped', 100, null),
    );
    t = await createProductTestApp(
      {
        product,
        modules: [
          ...buffcoreModules(product),
          { ...payments, jobs: [...(payments.jobs ?? []), consumer] },
        ],
        settings: {
          payments: {
            plans: { credits: { name: 'credits' } },
            lineTypes: { seats: 'seat', cloud: 'hosting' },
          },
        },
      },
      { http: stripe.http },
    );
  });
  beforeEach(async () => {
    received.length = 0;
    for (const table of [
      'payments_payment_lines',
      'payments_payments',
      'payments_events',
      'payments_customers',
      'events',
    ])
      await sql(`delete from ${table}`);
    stripe.events.length = 0;
    stripe.invoices.clear();
    stripe.charges.clear();
    stripe.disputes.clear();
    stripe.invoicePayments.length = 0;
    await sql(
      'insert into payments_customers (id, account_id, customer_id, plan) values (?, ?, ?, ?)',
      [uuidv7(), accountId, 'cus_1', 'credits'],
    );
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });

  it('records the first invoice and every renewal, maps configured types, and defaults unmapped prices', async () => {
    stripe.invoices.set('in_first', invoice('in_first'));
    stripe.emit('invoice.paid', { id: 'in_first' });
    await deliver();
    expect(await lines()).toHaveLength(1);
    stripe.invoices.set(
      'in_renewal',
      invoice('in_renewal', [line('il_a', 900), line('il_b', 100, 'cloud')]),
    );
    stripe.emit('invoice.paid', { id: 'in_renewal' });
    await deliver();
    expect((await lines()).filter((l) => l.invoiceId === 'in_renewal')).toMatchObject([
      {
        lineType: 'seat',
        amount: 900,
        paidAt: new Date('2027-01-01T00:00:00Z'),
        periodStart: new Date('2027-01-01T00:00:00Z'),
      },
      { lineType: 'hosting', amount: 100 },
    ]);
    expect((await events()).map((e) => e.props.lineType)).toEqual(['seat', 'seat', 'hosting']);
    expect(
      await paidLineOf(t.app.orm.em.fork(), String((await events())[0]?.props.lineId)),
    ).toMatchObject({ accountId });
    expect(await paidLineOf(t.app.orm.em.fork(), uuidv7())).toBeNull();
    expect(
      await sql('select distinct account_id from events where name = ?', ['payments.line_paid']),
    ).toEqual([{ account_id: accountId }]);
    stripe.invoices.set('in_default', invoice('in_default', [line('il_default', 100, 'unmapped')]));
    stripe.emit('invoice.paid', { id: 'in_default' });
    await deliver();
    expect((await events()).at(-1)?.props).toEqual({
      lineType: 'plan',
      amount: 100,
      currency: 'usd',
      lineId: expect.any(String),
      accountId,
    });
    expect(await lines(otherAccount)).toEqual([]);
  });

  it('skips a fully discounted first invoice and proration credit lines', async () => {
    const free = {
      ...line('il_free', 1000),
      discount_amounts: [{ amount: 1000, discount: 'di_free' }],
    };
    stripe.invoices.set('in_free', {
      ...invoice('in_free', [free]),
      amount_due: 0,
      amount_paid: 0,
    });
    stripe.emit('invoice.paid', { id: 'in_free' });
    await deliver();
    expect(await lines()).toEqual([]);
    expect(await events()).toEqual([]);
    stripe.invoices.set(
      'in_proration',
      invoice('in_proration', [line('il_credit', -300), line('il_zero', 0), line('il_paid', 500)]),
    );
    stripe.emit('invoice.paid', { id: 'in_proration' });
    await deliver();
    expect(await lines()).toMatchObject([{ providerLineId: 'il_paid', amount: 200 }]);
    expect(await events()).toHaveLength(1);
  });

  it('allocates only the downgrade’s collected net across positive lines', async () => {
    stripe.invoices.set('in_downgrade', {
      ...invoice('in_downgrade', [
        line('il_credit', -50),
        line('il_b', 25),
        line('il_a', 50, 'cloud'),
      ]),
      amount_paid: 25,
    });
    stripe.emit('invoice.paid', { id: 'in_downgrade' });
    await deliver();
    expect(await lines()).toMatchObject([
      { providerLineId: 'il_a', amount: 17 },
      { providerLineId: 'il_b', amount: 8 },
    ]);
    expect((await events()).map((e) => e.props.amount)).toEqual([17, 8]);
  });

  it('deducts a customer credit balance and spreads only collected net and charged tax', async () => {
    stripe.invoices.set('in_balance', {
      ...invoice('in_balance', [line('il_b', 600), line('il_a', 400, 'cloud')]),
      starting_balance: -700,
      amount_due: 330,
      amount_paid: 330,
      total_taxes: [{ amount: 30 }],
    });
    stripe.emit('invoice.paid', { id: 'in_balance' });
    await deliver();
    expect(await lines()).toMatchObject([
      { providerLineId: 'il_a', amount: 120, tax: 12 },
      { providerLineId: 'il_b', amount: 180, tax: 18 },
    ]);
    expect((await events()).map((e) => e.props.amount)).toEqual([120, 180]);
  });

  it('records nothing when credit covers the invoice and skips zero shares with stable ID tie-breaking', async () => {
    stripe.invoices.set('in_no_cash', {
      ...invoice('in_no_cash', [line('il_free_credit', 100)]),
      amount_paid: 0,
    });
    stripe.emit('invoice.paid', { id: 'in_no_cash' });
    await deliver();
    expect(await lines()).toEqual([]);
    expect(await events()).toEqual([]);
    stripe.invoices.set('in_rounding', {
      ...invoice('in_rounding', [line('il_c', 1), line('il_b', 1), line('il_a', 1)]),
      amount_paid: 1,
    });
    stripe.emit('invoice.paid', { id: 'in_rounding' });
    await deliver();
    expect(await lines()).toMatchObject([{ providerLineId: 'il_a', amount: 1 }]);
    expect(await events()).toHaveLength(1);
  });

  it('subtracts coupons and pretax credit grants without counting a discount twice', async () => {
    const coupon = {
      ...line('il_coupon', 2000),
      discount_amounts: [{ amount: 1000, discount: 'di_half' }],
    };
    const credits = {
      ...line('il_credits', 2000),
      discount_amounts: [{ amount: 500, discount: 'di_quarter' }],
      pretax_credit_amounts: [
        { amount: 500, type: 'discount', discount: 'di_quarter' },
        { amount: 250, type: 'credit_balance_transaction' },
      ],
    };
    const pretax = {
      ...line('il_pretax', 500),
      pretax_credit_amounts: [{ amount: 400, type: 'discount' }],
    };
    stripe.invoices.set('in_discounted', {
      ...invoice('in_discounted', [coupon, credits, pretax]),
      amount_paid: 2350,
    });
    stripe.emit('invoice.paid', { id: 'in_discounted' });
    await deliver();
    expect((await lines()).map((l) => l.amount)).toEqual([1000, 1250, 100]);
    expect((await events()).map((e) => e.props.amount)).toEqual([1000, 1250, 100]);
  });

  it('keeps exclusive and inclusive tax beside the tax-exclusive paid amount', async () => {
    const exclusive = {
      ...line('il_exclusive', 1000),
      taxes: [{ amount: 100, tax_behavior: 'exclusive' }],
    };
    const inclusive = {
      ...line('il_inclusive', 1100),
      taxes: [{ amount: 100, tax_behavior: 'inclusive' }],
    };
    stripe.invoices.set('in_tax', {
      ...invoice('in_tax', [exclusive, inclusive]),
      amount_paid: 2200,
      total_taxes: [{ amount: 200 }],
    });
    stripe.emit('invoice.paid', { id: 'in_tax' });
    await deliver();
    expect(await lines()).toMatchObject([
      { amount: 1000, tax: 100 },
      { amount: 1000, tax: 100 },
    ]);
    expect((await events()).map((e) => e.props.amount)).toEqual([1000, 1000]);
  });

  it('declares configured line types in the composition before any event is emitted', async () => {
    const declaration = t.app.composition.events.get('payments.line_paid');
    expect(DEFAULT_LINE_TYPES).toEqual(['plan']);
    expect(declaration?.props?.lineType).toEqual(['plan', 'seat', 'hosting']);
    expect(payments.events).not.toHaveProperty('payments.line_paid');
    expect(payments.events).not.toHaveProperty('payments.line_refunded');
    // The manifest stays as given; its derived events are in the composition (moduleEvents).
    expect(t.app.composition.moduleEvents.get('payments')?.['payments.line_paid']).toBe(
      declaration,
    );
    expect(validProps(declaration?.props, { lineType: 'hosting' })).toBe(true);
    stripe.invoices.set('in_declared', invoice('in_declared', [line('il_host', 100, 'cloud')]));
    stripe.emit('invoice.paid', { id: 'in_declared' });
    await deliver();
    expect(t.app.composition.events.get('payments.line_paid')).toBe(declaration);
    expect((await events())[0]?.props.lineType).toBe('hosting');
  });

  it('records another account’s renewal as the system when a member queued the sync', async () => {
    await sql('insert into payments_customers (id, account_id, customer_id) values (?, ?, ?)', [
      uuidv7(),
      otherAccount,
      'cus_other',
    ]);
    stripe.invoices.set('in_other', invoice('in_other', undefined, 'paid', 'cus_other'));
    stripe.emit('invoice.paid', { id: 'in_other' });
    await t.server.inject({
      method: 'POST',
      url: '/v1/ext/payments/events',
      headers: actAs(member),
    });
    expect(
      await sql(
        "select actor from buffcore_jobs where name = 'payments.sync' and key = 'now' and state = 'waiting'",
      ),
    ).toMatchObject([{ actor: { kind: 'member', id: member.id } }]);
    await drainJobs(t.app);
    expect(
      await sql(
        "select actor_kind, actor_id, account_id from events where name = 'payments.line_paid'",
      ),
    ).toEqual([{ actor_kind: 'system', actor_id: 'system', account_id: otherAccount }]);
    expect(received).toEqual([
      {
        lineId: (await lines(otherAccount))[0]?.id,
        accountId: otherAccount,
        actor: { kind: 'system', id: 'system' },
      },
    ]);
  });

  it('uses Checkout invoice IDs to avoid duplicates with invoice.paid and webhook replays', async () => {
    stripe.invoices.set('in_once', invoice('in_once', [line('il_once', 500, 'cloud')]));
    stripe.emit('checkout.session.completed', {
      id: 'cs_once',
      customer: 'cus_1',
      metadata: { plan: 'credits' },
      subscription: null,
      payment_status: 'paid',
      amount_total: 500,
      currency: 'usd',
      invoice: 'in_once',
    });
    await deliver();
    expect(await lines()).toHaveLength(1);
    stripe.emit('invoice.paid', { id: 'in_once' });
    await deliver();
    await sql('delete from payments_events');
    await deliver();
    expect(await lines()).toHaveLength(1);
    expect(await events()).toHaveLength(1);
    expect(received).toEqual([
      { lineId: (await lines())[0]?.id, accountId, actor: { kind: 'system', id: 'system' } },
    ]);
    expect(await sql('select id from payments_payments')).toHaveLength(1);
  });

  it('publishes the account and local line IDs for Checkout and recurring invoice lines', async () => {
    await sql('insert into payments_customers (id, account_id, customer_id) values (?, ?, ?)', [
      uuidv7(),
      otherAccount,
      'cus_other',
    ]);
    stripe.invoices.set('in_once', invoice('in_once', [line('il_once', 500, 'cloud')]));
    stripe.emit('checkout.session.completed', {
      id: 'cs_once',
      customer: 'cus_1',
      metadata: { plan: 'credits' },
      payment_status: 'paid',
      amount_total: 500,
      currency: 'usd',
      invoice: 'in_once',
    });
    stripe.invoices.set('in_renewal', invoice('in_renewal', undefined, 'paid', 'cus_other'));
    stripe.emit('invoice.paid', { id: 'in_renewal' });
    await deliver();

    expect(t.app.composition.events.get('payments.line_paid')?.props).toMatchObject({
      accountId: 'id',
      lineId: 'id',
    });
    expect(received).toMatchObject([
      { accountId, lineId: (await lines())[0]?.id },
      { accountId: otherAccount, lineId: (await lines(otherAccount))[0]?.id },
    ]);
  });

  it('records no lines for failed or void invoices, unknown customers, and untrusted deliveries', async () => {
    for (const status of ['open', 'void']) {
      stripe.invoices.set(status, invoice(status, undefined, status));
      stripe.emit(status === 'open' ? 'invoice.payment_failed' : 'invoice.voided', { id: status });
    }
    stripe.invoices.set('in_other', invoice('in_other', undefined, 'paid', 'cus_other'));
    stripe.emit('invoice.paid', { id: 'in_other' });
    await deliver();
    // A paid invoice exists upstream, but the claimed event was never recorded by Stripe.
    stripe.invoices.set('in_forged', invoice('in_forged'));
    const forged = {
      id: 'evt_forged',
      type: 'invoice.paid',
      data: { object: { id: 'in_forged' } },
    };
    await deliver(undefined, forged);
    await deliver('t=1,v1=bad', forged);
    await deliver(undefined, forged, member);
    await deliver(
      't=1,v1=bad',
      forged,
      {
        kind: 'client',
        id: 'machine',
        roles: ['owner'],
        via: 'api-key',
        credentialId: 'machine',
      },
      403,
    );
    expect(await lines()).toEqual([]);
    expect(await events()).toEqual([]);
  });

  it('ignores refunds without a known invoice and accepts invoice lines without a price or period', async () => {
    stripe.emit('charge.refunded', { id: 'ch_missing' });
    refund(100, 'ch_unlinked', 'pi_without_invoice');
    await deliver();
    expect(await lines()).toEqual([]);
    expect(await events('payments.line_refunded')).toEqual([]);
    stripe.invoices.set(
      'in_adhoc',
      invoice('in_adhoc', [{ id: 'il_adhoc', amount: 50, currency: 'usd' }]),
    );
    stripe.emit('invoice.paid', { id: 'in_adhoc' });
    await deliver();
    expect(await lines()).toMatchObject([
      { lineType: 'plan', amount: 50, periodStart: null, periodEnd: null },
    ]);
  });

  it('gives a refund’s tie to the lowest line ID in code-unit order, as recording does (BC-D40)', async () => {
    // 'il_1B' sorts before 'il_1a' by code unit; a database collation may put 'il_1a' first.
    stripe.invoices.set(
      'in_renewal',
      invoice('in_renewal', [line('il_1a', 500), line('il_1B', 500)]),
    );
    link();
    await deliver();
    refund(1);
    await deliver();
    const byId = Object.fromEntries(
      (await lines()).map((l) => [l.providerLineId, l.refundedAmount]),
    );
    expect(byId).toEqual({ il_1B: 1, il_1a: 0 });
  });

  it('splits partial refunds pro rata, emits deltas, and fully reverses without replaying', async () => {
    stripe.invoices.set(
      'in_renewal',
      invoice('in_renewal', [line('il_a', 900), line('il_b', 100, 'cloud')]),
    );
    link();
    // Refund arrives before invoice.paid: the paid lines and reversal still commit together.
    refund(950);
    await deliver();
    expect(await lines()).toMatchObject([
      { refundedAmount: 855, refundedAt: expect.any(Date) },
      { refundedAmount: 95, refundedAt: expect.any(Date) },
    ]);
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([855, 95]);
    refund(950);
    await deliver();
    expect(await events('payments.line_refunded')).toHaveLength(2);
    refund(1000);
    await deliver();
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([
      855, 95, 45, 5,
    ]);
    expect((await lines()).map((l) => l.refundedAmount)).toEqual([900, 100]);
    await sql('delete from payments_events');
    await deliver();
    expect(await events()).toHaveLength(2);
    expect(await events('payments.line_refunded')).toHaveLength(4);
  });

  it('paginates invoice lines, Invoice Payments and charges and sums refunds across payments', async () => {
    stripe.invoices.set(
      'in_renewal',
      invoice('in_renewal', [line('il_a', 100), line('il_b', 100), line('il_c', 100)]),
    );
    for (let n = 1; n <= 3; n++) {
      link(`inpay_${n}`, `pi_${n}`);
      refund(25, `ch_${n}`, `pi_${n}`);
    }
    refund(25, 'ch_4', 'pi_1');
    refund(25, 'ch_5', 'pi_1');
    await deliver();
    expect(await lines()).toHaveLength(3);
    expect((await lines()).map((l) => l.refundedAmount)).toEqual([43, 41, 41]);
    expect((await lines())[2]?.refundedAt).toBeInstanceOf(Date);
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([
      43, 41, 41,
    ]);
  });

  it('shares partial refunds across types pro rata to net plus tax, excluding tax from commission events', async () => {
    const seat = { ...line('il_seat', 900), taxes: [{ amount: 90, tax_behavior: 'exclusive' }] };
    const cloud = {
      ...line('il_cloud', 100, 'cloud'),
      taxes: [{ amount: 10, tax_behavior: 'exclusive' }],
    };
    stripe.invoices.set('in_renewal', {
      ...invoice('in_renewal', [seat, cloud]),
      amount_paid: 1100,
      total_taxes: [{ amount: 100 }],
    });
    link();
    refund(550);
    stripe.charges.set('ch_1', { ...stripe.charges.get('ch_1'), amount: 1100 });
    await deliver();
    expect(await lines()).toMatchObject([
      { lineType: 'hosting', amount: 100, tax: 10, refundedAmount: 50, refundedTax: 5 },
      { lineType: 'seat', amount: 900, tax: 90, refundedAmount: 450, refundedTax: 45 },
    ]);
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([50, 450]);
    // Above-invoice reversals still cannot exceed either the net amount or tax of a line.
    refund(2000);
    stripe.charges.set('ch_1', { ...stripe.charges.get('ch_1'), amount: 1100 });
    await deliver();
    expect(await lines()).toMatchObject([
      { refundedAmount: 100, refundedTax: 10 },
      { refundedAmount: 900, refundedTax: 90 },
    ]);
  });

  it('lowers cumulative reversals after a failed refund and emits signed corrections once', async () => {
    stripe.invoices.set(
      'in_renewal',
      invoice('in_renewal', [line('il_a', 900), line('il_b', 100, 'cloud')]),
    );
    link();
    refund(500);
    await deliver();
    stripe.charges.set('ch_1', { ...stripe.charges.get('ch_1'), amount_refunded: 100 });
    stripe.emit('charge.refund.updated', { id: 're_failed', charge: 'ch_1', status: 'failed' });
    await deliver();
    expect((await lines()).map((l) => l.refundedAmount)).toEqual([90, 10]);
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([
      450, 50, -360, -40,
    ]);
    stripe.charges.set('ch_1', { ...stripe.charges.get('ch_1'), amount_refunded: 0 });
    stripe.emit('charge.refund.updated', {
      id: 're_all_failed',
      charge: { id: 'ch_1' },
      status: 'failed',
    });
    await deliver();
    expect(await lines()).toMatchObject([
      { refundedAmount: 0, refundedAt: null },
      { refundedAmount: 0, refundedAt: null },
    ]);
    const count = (await events('payments.line_refunded')).length;
    await sql('delete from payments_events');
    await deliver();
    expect(await events('payments.line_refunded')).toHaveLength(count);
  });

  it('backfills pre-upgrade lines for a lost dispute, ignores won disputes, and caps overlapping refunds', async () => {
    stripe.invoices.set(
      'in_renewal',
      invoice('in_renewal', [line('il_a', 900), line('il_b', 100, 'cloud')]),
    );
    link();
    stripe.charges.set('ch_1', {
      id: 'ch_1',
      payment_intent: 'pi_1',
      amount: 1000,
      amount_refunded: 0,
    });
    stripe.disputes.set('dp_1', { id: 'dp_1', charge: 'ch_1', amount: 1000, status: 'won' });
    stripe.emit('charge.dispute.closed', { id: 'dp_1', charge: 'ch_1', status: 'won' });
    await deliver();
    expect(await events('payments.line_refunded')).toEqual([]);
    // Simulate an invoice paid before lines were stored; the lost dispute alone must backfill it.
    await sql('delete from payments_payment_lines');
    await sql('delete from events');
    stripe.disputes.set('dp_1', { id: 'dp_1', charge: 'ch_1', amount: 1000, status: 'lost' });
    stripe.emit('charge.dispute.closed', { id: 'dp_1', charge: { id: 'ch_1' }, status: 'lost' });
    await deliver();
    expect((await lines()).map((l) => l.refundedAmount)).toEqual([900, 100]);
    expect(await events()).toHaveLength(2);
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([900, 100]);
    refund(100);
    await deliver();
    expect(await events('payments.line_refunded')).toHaveLength(2);
    stripe.emit('charge.refund.updated', { id: 're_no_charge', status: 'failed' });
    await deliver();
    expect(await events('payments.line_refunded')).toHaveLength(2);
  });

  it.each(['refund', 'lost dispute'])(
    'keeps syncing after recomposition removes an old line type: %s',
    async (kind) => {
      stripe.invoices.set('in_renewal', invoice('in_renewal', [line('il_old', 100, 'cloud')]));
      stripe.emit('invoice.paid', { id: 'in_renewal' });
      await deliver();
      const [old] = await lines();
      const original = t.app.composition;
      try {
        t.app.composition = resolveComposition({
          product,
          modules: [
            ...buffcoreModules(product),
            { ...payments, jobs: [...(payments.jobs ?? []), consumer] },
          ],
          settings: { payments: { plans: { credits: { name: 'credits' } }, lineTypes: {} } },
        });
        expect(t.app.composition.events.get('payments.line_paid')?.props?.lineType).toEqual([
          'plan',
        ]);
        expect(t.app.composition.events.get('payments.line_refunded')?.props).not.toHaveProperty(
          'lineType',
        );
        link();
        if (kind === 'refund') refund(100);
        else {
          stripe.charges.set('ch_1', {
            id: 'ch_1',
            payment_intent: 'pi_1',
            amount: 100,
            amount_refunded: 0,
          });
          stripe.disputes.set('dp_old', {
            id: 'dp_old',
            charge: 'ch_1',
            amount: 100,
            status: 'lost',
          });
          stripe.emit('charge.dispute.closed', { id: 'dp_old', charge: 'ch_1', status: 'lost' });
        }
        await deliver();
        expect((await events('payments.line_refunded'))[0]?.props).toEqual({
          lineId: old?.id,
          amount: 100,
          currency: 'usd',
        });
        expect(await paidLineOf(t.app.orm.em.fork(), old?.id ?? '')).toMatchObject({
          lineType: 'hosting',
          refundedAmount: 100,
        });
        stripe.invoices.set('in_later', invoice('in_later', [line('il_later', 100, 'cloud')]));
        stripe.emit('invoice.paid', { id: 'in_later' });
        await deliver();
        expect(await lines()).toHaveLength(2);
        expect((await events()).at(-1)?.props.lineType).toBe('plan');
      } finally {
        t.app.composition = original;
      }
    },
  );

  it('ignores legacy zero and negative lines when allocating a refund', async () => {
    stripe.invoices.set('in_renewal', invoice('in_renewal', [line('il_positive', 100)]));
    for (const [id, amount, tax] of [
      ['il_zero', 0, 100],
      ['il_negative', -50, 0],
    ] as const) {
      await sql(
        'insert into payments_payment_lines (id, account_id, invoice_id, provider_line_id, line_type, amount, tax, currency, paid_at) values (?, ?, ?, ?, ?, ?, ?, ?, now())',
        [uuidv7(), accountId, 'in_renewal', id, 'plan', amount, tax, 'usd'],
      );
    }
    link();
    refund(50);
    await deliver();
    expect(await lines()).toMatchObject([
      { providerLineId: 'il_negative', refundedAmount: 0, refundedAt: null },
      { providerLineId: 'il_positive', refundedAmount: 50 },
      { providerLineId: 'il_zero', refundedTax: 0, refundedAt: null },
    ]);
    expect((await events('payments.line_refunded')).map((e) => e.props.amount)).toEqual([50]);
  });

  it('rolls back the line and event if event validation fails', async () => {
    const ctx = t.app.ctx();
    await expect(
      ctx.em.transactional((em) =>
        recordLines({ ...ctx, em }, accountId, {
          id: 'in_bad',
          customerId: 'cus_1',
          settled: true,
          failed: false,
          amount: 100,
          amountPaid: 100,
          tax: 0,
          currency: 'usd',
          paidAt: new Date(),
          lines: [
            {
              id: 'il_bad',
              lookupKey: 'seats',
              amount: 100,
              currency: 'customer text',
              periodStart: null,
              periodEnd: null,
            },
          ],
        }),
      ),
    ).rejects.toThrow('declaration');
    expect(await lines()).toEqual([]);
    expect(await events()).toEqual([]);
    expect(validProps(lineEvent(['hosting']).props, { lineType: 'customer text' })).toBe(false);
    expect(validProps(lineEvent(['hosting']).props, { currency: 'a customer address' })).toBe(
      false,
    );
  });

  it('exports and deletes only this account’s lines, including refunds', async () => {
    stripe.invoices.set('in_renewal', invoice('in_renewal'));
    link();
    refund(200);
    await deliver();
    await sql('insert into payments_customers (id, account_id, customer_id) values (?, ?, ?)', [
      uuidv7(),
      otherAccount,
      'cus_other',
    ]);
    stripe.invoices.set('in_other', invoice('in_other', undefined, 'paid', 'cus_other'));
    stripe.emit('invoice.paid', { id: 'in_other' });
    await deliver();
    const people = { accountId, userIds: [], emails: [], subjects: {} };
    expect(
      (await exportPayments(t.app.ctx(), people)).json['payments/billing.json'].lines,
    ).toMatchObject([{ accountId, refundedAmount: 200 }]);
    await deletePayments(t.app.ctx(), { ...people, anonymousId: 'anon' });
    expect(await lines()).toEqual([]);
    expect(await lines(otherAccount)).toHaveLength(1);
  });
});
