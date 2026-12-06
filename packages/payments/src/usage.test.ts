// @vitest-environment node
import { createHash } from 'node:crypto';
// Metered prices (BR50) against a fake Stripe: Checkout carries a plan's metered price with no
// quantity and refuses one that isn't metered; reportUsage counts a key once, refuses a price the
// plan doesn't name, and its job sends to Stripe's meter, retrying a failed send; the billing read
// and the console's overview show this period's usage to those who see billing and no one else;
// usage is a paid line of its own type; no route or tool reports usage.
import { defineProduct } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { type Actor, BUFFCORE_VERSION } from '@buffcore/server';
import { drainJobs, queuedJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerEntity, PaymentEntity, UsageEntity } from './entity.ts';
import payments, { deletePayments, exportPayments, paidLinesOf, reportUsage } from './server.ts';
import { portalMark, portalSwitches } from './stripe-portal.ts';
import { fakeStripe, meteredPrice, price, TEST_KEY } from './test/fake-stripe.ts';
import { SEND_USAGE, sendUsage } from './usage.ts';

const accountId = MINIMAL.account.id;
const viewer: Actor = { kind: 'member', id: uuidv7(), accountIds: [accountId] };
const payer: Actor = { kind: 'member', id: uuidv7(), accountIds: [accountId] };
const DAY = 24 * 60 * 60_000;
const product = defineProduct({
  name: 'Metered',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: [],
  extensions: {
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
  },
});
const plans = {
  pro: { name: 'test.pro', metered: { 'pro-hours': { unit: 'test.hours' } } },
  plus: { name: 'test.plus', metered: { 'plus-flat': { unit: 'test.hours' } } },
  basic: { name: 'test.basic' },
  team: { name: 'test.team', quantity: true, metered: { 'pro-hours': { unit: 'test.hours' } } },
  // An add-on whose metered price is on pro's meter: never on one subscription with pro.
  boost: { name: 'test.boost', addOn: true, metered: { 'boost-hours': { unit: 'test.hours' } } },
  lite: { name: 'test.lite', metered: { 'lite-calls': { unit: 'test.hours' } } },
};
const hoursMeter = {
  id: 'mtr_hours',
  status: 'active',
  event_name: 'hours_used',
  default_aggregation: { formula: 'sum' },
  customer_mapping: { event_payload_key: 'stripe_customer_id', type: 'by_id' },
  value_settings: { event_payload_key: 'value' },
};

describe('metered prices', () => {
  let t: TestApp;
  const stripe = fakeStripe();
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const get = (url: string, as: Actor, locale = 'en') =>
    t.server.inject({ method: 'GET', url, headers: { ...actAs(as), 'accept-language': locale } });
  const checkout = (plan: string, locale = 'en') =>
    t.server.inject({
      method: 'POST',
      url: `/v1/ext/payments/accounts/${accountId}/checkout`,
      headers: { ...actAs(member), 'accept-language': locale },
      payload: { plan },
    });
  const report = (over: Partial<Parameters<typeof reportUsage>[2]> = {}, account = accountId) =>
    reportUsage(t.app.ctx(), account, {
      price: 'pro-hours',
      quantity: 3,
      at: new Date(),
      key: 'run-1',
      ...over,
    });
  const usageRows = () =>
    sql<{ key: string; state: string; attempts: number; error: string | null }>(
      'select key, state, attempts, error from payments_usage order by id',
    );

  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    stripe.prices.push(
      price('pro', 2900, 'month'),
      price('plus', 900, 'month'),
      price('basic', 500, 'month'),
      price('team', 1500, 'month'),
      price('boost', 300, 'month'),
      price('lite', 700, 'month'),
      meteredPrice('pro-hours', 'mtr_hours', '2.5'),
      meteredPrice('boost-hours', 'mtr_hours', '1'),
      meteredPrice('lite-calls', 'mtr_lite', '1'),
      // A licensed price where a metered one is named: Start refuses it.
      price('plus-flat', 100, 'month'),
    );
    stripe.meters.set('mtr_hours', hoursMeter);
    stripe.meters.set('mtr_lite', { ...hoursMeter, id: 'mtr_lite', event_name: 'calls' });
    t = await createProductTestApp(
      {
        product,
        modules: [
          ...buffcoreModules(product, {
            identity: {
              accountRoles: { viewer: ['payments.get_billing'], payer: ['payments.change_items'] },
            },
          }),
          payments,
        ],
        settings: { payments: { plans } },
        catalogs: [
          {
            en: {
              'test.pro': 'Pro',
              'test.plus': 'Plus',
              'test.basic': 'Basic',
              'test.hours': 'Hours',
            },
            es: { 'test.hours': 'Horas' },
          },
        ],
      },
      { http: stripe.http },
    );
    for (const [person, role] of [
      [viewer, 'viewer'],
      [payer, 'payer'],
    ] as const)
      await sql(
        'insert into account_members (id, account_id, user_id, role, created_at) values (?, ?, ?, ?, now())',
        [uuidv7(), accountId, person.id, role],
      );
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });
  beforeEach(async () => {
    await sql('delete from payments_usage');
    await sql('delete from payments_customers');
    await sql("delete from buffcore_jobs where name = 'payments.send_usage'");
    stripe.meterEvents.clear();
    const em = t.app.orm.em.fork();
    em.create(CustomerEntity, {
      accountId,
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      plan: 'pro',
      items: [
        { priceId: 'price_pro', plan: 'pro', quantity: 1 },
        { priceId: 'price_pro-hours', plan: 'pro-hours', quantity: 1, metered: true },
      ],
      status: 'active',
      periodStart: new Date(Date.now() - 10 * DAY),
      periodEnd: new Date(Date.now() + 20 * DAY),
    });
    await em.flush();
  });

  it("Checkout carries the plan's metered price with no quantity, and refuses one not metered", async () => {
    await sql('delete from payments_customers');
    const res = await checkout('pro');
    expect(res.statusCode).toBe(200);
    expect(Object.fromEntries(stripe.sent('/v1/checkout/sessions'))).toMatchObject({
      'line_items[0][price]': 'price_pro',
      'line_items[0][quantity]': '1',
      'line_items[1][price]': 'price_pro-hours',
    });
    expect(stripe.sent('/v1/checkout/sessions').has('line_items[1][quantity]')).toBe(false);

    const refused = await checkout('plus');
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      code: 'price_missing',
      messageKey: 'payments.errors.notMetered',
      message: expect.stringContaining('Stripe meter'),
    });
    expect((await checkout('plus', 'es')).json().message).toContain('medidor de Stripe');
  });

  it('counts a key reported twice once, sends it to the meter, and marks it taken', async () => {
    expect(await report()).toEqual({ id: expect.any(String), counted: true });
    const again = await report();
    expect(again.counted).toBe(false);
    await drainJobs(t.app);
    expect(await report()).toMatchObject({ counted: false });
    await drainJobs(t.app);
    expect(await usageRows()).toEqual([{ key: 'run-1', state: 'taken', attempts: 1, error: null }]);
    expect([...stripe.meterEvents.values()]).toEqual([
      expect.objectContaining({
        event_name: 'hours_used',
        'payload[stripe_customer_id]': 'cus_1',
        'payload[value]': '3',
        identifier: again.id,
      }),
    ]);
  });

  it('retries a failed send by the job, then marks it taken; the caller never retries', async () => {
    await report();
    stripe.refuse(500, '/v1/billing/meter_events');
    await expect(drainJobs(t.app)).rejects.toThrow();
    expect(await usageRows()).toEqual([
      { key: 'run-1', state: 'failed', attempts: 1, error: 'provider_error' },
    ]);
    const [job] = await queuedJobs(t.app, SEND_USAGE);
    expect(job).toMatchObject({ state: 'waiting', attempts: 1 });
    expect(job?.runAt.getTime()).toBeGreaterThan(Date.now());
    expect(stripe.meterEvents.size).toBe(0);

    await sql("update buffcore_jobs set run_at = now() where name = 'payments.send_usage'");
    await drainJobs(t.app);
    expect(await usageRows()).toEqual([{ key: 'run-1', state: 'taken', attempts: 2, error: null }]);
    expect(stripe.meterEvents.size).toBe(1);
  });

  it("refuses a price the account's plan doesn't name, and an account with no live subscription", async () => {
    await expect(report({ price: 'plus-flat' })).rejects.toMatchObject({
      code: 'conflict',
      messageKey: 'payments.errors.meteredNotInPlan',
    });
    await expect(report({ price: 'nothing' })).rejects.toMatchObject({
      messageKey: 'payments.errors.meteredNotInPlan',
    });
    await expect(report({ quantity: 0 })).rejects.toMatchObject({ status: 400 });
    await expect(report({ quantity: 1.5 })).rejects.toMatchObject({ status: 400 });
    await expect(report({ at: new Date(Date.now() - 40 * DAY) })).rejects.toMatchObject({
      messageKey: 'payments.errors.usageTime',
    });
    await expect(report({ key: '' })).rejects.toMatchObject({ status: 400 });
    await sql("update payments_customers set status = 'canceled'");
    await expect(report()).rejects.toMatchObject({ messageKey: 'payments.errors.noSubscription' });
    await expect(report({}, MINIMAL.owner.id)).rejects.toMatchObject({
      messageKey: 'payments.errors.noSubscription',
    });
    expect(await usageRows()).toEqual([]);
  });

  it("shows this period's quantity and amount to those who see billing, and no one else", async () => {
    await report({ key: 'a', quantity: 3 });
    await report({ key: 'b', quantity: 4, at: new Date(Date.now() - DAY) });
    await drainJobs(t.app);
    await report({ key: 'c', quantity: 2 }); // not yet sent: pending
    // Before this period began: not this period's.
    await sql(
      `insert into payments_usage (id, account_id, price, quantity, at, key, state, reported_at)
       values (?, ?, 'pro-hours', 50, now() - interval '15 days', 'old', 'taken', now())`,
      [uuidv7(), accountId],
    );
    const usage = [
      { price: 'pro-hours', unit: 'Hours', quantity: 9, pending: 2, amount: 23, currency: 'usd' },
    ];
    const billing = `/v1/ext/payments/accounts/${accountId}`;
    for (const reader of [member, viewer]) {
      const res = await get(billing, reader);
      expect(res.statusCode).toBe(200);
      expect(res.json().usage).toEqual(usage);
    }
    expect((await get(billing, viewer, 'es')).json().usage[0].unit).toBe('Horas');
    for (const reader of [payer, { ...member, id: uuidv7(), accountIds: [uuidv7()] } as Actor])
      expect((await get(billing, reader)).statusCode).toBe(403);

    const overview = '/v1/admin/ext/payments/overview';
    // Every metered price the plans name; a licensed one has no per-unit amount.
    const none = { unit: 'Hours', quantity: 0, pending: 0, currency: 'usd' };
    expect((await get(overview, owner)).json().usage).toEqual([
      ...usage,
      { ...none, price: 'plus-flat', amount: null },
      { ...none, price: 'boost-hours', amount: 0 },
      { ...none, price: 'lite-calls', amount: 0 },
    ]);
    for (const reader of [member, viewer, payer])
      expect((await get(overview, reader)).statusCode).toBe(403);

    // A plan without metered prices shows none.
    await sql(
      `update payments_customers set plan = 'basic', items = '[{"plan":"basic","quantity":1}]'`,
    );
    expect((await get(billing, member)).json().usage).toEqual([]);
  });

  it("keeps the metered item out of the plan's items, and keeps it through a change of plan", async () => {
    stripe.subscriptions.set('sub_1', {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'active',
      items: {
        data: [
          { id: 'si_hours', price: stripe.prices.find((p) => p.lookup_key === 'pro-hours') },
          { id: 'si_pro', price: stripe.prices[0], quantity: 1 },
        ].map((item) => ({
          ...item,
          current_period_start: 1_798_761_600,
          current_period_end: 1_801_440_000,
        })),
      },
    });
    stripe.emit('customer.subscription.updated', { id: 'sub_1' });
    await t.server.inject({ method: 'POST', url: '/v1/ext/payments/events' });
    await drainJobs(t.app);
    const billing = (await get(`/v1/ext/payments/accounts/${accountId}`, member)).json();
    expect(billing.subscription).toMatchObject({
      plan: 'pro',
      items: [{ plan: 'pro', quantity: 1 }],
    });
    const [row] = await sql<{ period_start: Date }>('select period_start from payments_customers');
    expect(new Date(row?.period_start ?? 0).getTime()).toBe(1_798_761_600_000);

    const res = await t.server.inject({
      method: 'PUT',
      url: `/v1/ext/payments/accounts/${accountId}/items`,
      headers: actAs(member),
      payload: { items: [{ plan: 'team', quantity: 2 }] },
    });
    expect(res.statusCode).toBe(200);
    expect(Object.fromEntries(stripe.sent('/v1/subscriptions/sub_1'))).toEqual({
      'items[0][id]': 'si_hours',
      'items[1][id]': 'si_pro',
      'items[1][deleted]': 'true',
      'items[2][price]': 'price_team',
      'items[2][quantity]': '2',
    });
  });

  it('refuses two metered prices on one meter, and a meter or price whose amount Payments would show wrong', async () => {
    await sql('delete from payments_customers');
    const start = (items: { plan: string; quantity: number }[], locale = 'en') =>
      t.server.inject({
        method: 'POST',
        url: `/v1/ext/payments/accounts/${accountId}/checkout`,
        headers: { ...actAs(member), 'accept-language': locale },
        payload: { items },
      });
    const shared = await start([
      { plan: 'pro', quantity: 1 },
      { plan: 'boost', quantity: 1 },
    ]);
    expect(shared.statusCode).toBe(409);
    expect(shared.json()).toMatchObject({ messageKey: 'payments.errors.sharedMeter' });
    const sharedEs = await start(
      [
        { plan: 'pro', quantity: 1 },
        { plan: 'boost', quantity: 1 },
      ],
      'es',
    );
    expect(sharedEs.json().message).toContain('mismo medidor');

    const lite = [{ plan: 'lite', quantity: 1 }];
    const setup = async () => (await start(lite)).json().messageKey;
    const calls = stripe.prices.find((p) => p.lookup_key === 'lite-calls') as Record<
      string,
      unknown
    >;
    const meter = stripe.meters.get('mtr_lite') as Record<string, unknown>;
    meter.default_aggregation = { formula: 'count' };
    expect(await setup()).toBe('payments.errors.meterSetup');
    meter.default_aggregation = { formula: 'sum' };
    meter.status = 'inactive';
    expect(await setup()).toBe('payments.errors.meterSetup');
    meter.status = 'active';
    calls.transform_quantity = { divide_by: 1000, round: 'up' };
    expect(await setup()).toBe('payments.errors.meterSetup');
    delete calls.transform_quantity;
    expect((await start(lite)).statusCode).toBe(200);
  });

  it('writes the row and its send job together; a repeat re-queues an unsent report', async () => {
    // The queue's write fails once: the row goes with it, and the caller's retry counts it.
    await sql(`create or replace function payments_test_refuse() returns trigger language plpgsql as $$
      begin raise exception 'queue refused'; end $$`);
    await sql(`create trigger payments_test_refuse before insert on buffcore_jobs
      for each row when (new.name = 'payments.send_usage') execute function payments_test_refuse()`);
    try {
      await expect(report()).rejects.toThrow();
    } finally {
      await sql('drop trigger payments_test_refuse on buffcore_jobs');
    }
    expect(await usageRows()).toEqual([]);
    expect(await report()).toMatchObject({ counted: true });

    // A row left unsent with no job (as an older release could): the same report queues it again.
    await sql("delete from buffcore_jobs where name = 'payments.send_usage'");
    expect(await report()).toMatchObject({ counted: false });
    expect(await queuedJobs(t.app, SEND_USAGE)).toHaveLength(1);
    await drainJobs(t.app);
    expect(await usageRows()).toEqual([{ key: 'run-1', state: 'taken', attempts: 1, error: null }]);
    // Taken: the same report again queues nothing.
    expect(await report()).toMatchObject({ counted: false });
    expect(await queuedJobs(t.app, SEND_USAGE)).toHaveLength(0);
  });

  it('refuses a key that another report holds for other usage, and any other account', async () => {
    await report();
    await expect(report({ quantity: 7 })).rejects.toMatchObject({
      messageKey: 'payments.errors.usageKeyTaken',
    });
    const other = MINIMAL.owner.id;
    await sql(
      `insert into payments_customers (id, account_id, customer_id, subscription_id, plan, items, status)
       values (?, ?, 'cus_2', 'sub_2', 'pro', ?::jsonb, 'active')`,
      [uuidv7(), other, JSON.stringify([{ plan: 'pro', quantity: 1 }])],
    );
    await expect(report({}, other)).rejects.toMatchObject({
      messageKey: 'payments.errors.usageKeyTaken',
    });
    expect(await report({ key: 'run-2' }, other)).toMatchObject({ counted: true });
  });

  it('records a send before calling Stripe, so a job that dies after Stripe took it is never resent late', async () => {
    await report();
    // The job's own commit fails after Stripe took the event (as a worker dying would).
    await sql(`create or replace function payments_test_die() returns trigger language plpgsql as $$
      begin raise exception 'worker died'; end $$`);
    await sql(`create trigger payments_test_die before update on payments_usage
      for each row when (new.state = 'taken') execute function payments_test_die()`);
    try {
      await expect(drainJobs(t.app)).rejects.toThrow();
    } finally {
      await sql('drop trigger payments_test_die on payments_usage');
    }
    expect(stripe.meterEvents.size).toBe(1);
    expect(await usageRows()).toEqual([
      { key: 'run-1', state: 'pending', attempts: 1, error: null },
    ]);
    // A day later, a re-run (the queue's, or `ape jobs`) sends nothing.
    await sql("update payments_usage set reported_at = now() - interval '24 hours'");
    await sql("update buffcore_jobs set run_at = now() where name = 'payments.send_usage'");
    await drainJobs(t.app);
    expect(await usageRows()).toEqual([
      { key: 'run-1', state: 'failed', attempts: 1, error: 'too_late' },
    ]);
    expect(stripe.meterEvents.size).toBe(1);
  });

  it('never resends a tried report after about a day: it stays failed, too late', async () => {
    const id = uuidv7();
    await sql(
      `insert into payments_usage (id, account_id, price, quantity, at, key, state, attempts, error, reported_at)
       values (?, ?, 'pro-hours', 5, now() - interval '1 day', 'late', 'failed', 1, 'provider_error', now() - interval '24 hours')`,
      [id, accountId],
    );
    await sendUsage(t.app.ctx(), id);
    expect(await usageRows()).toEqual([
      { key: 'late', state: 'failed', attempts: 1, error: 'too_late' },
    ]);
    expect(stripe.meterEvents.size).toBe(0);
  });

  it("turns off the portal's plan switch when a plan has metered prices, and makes a new configuration", async () => {
    const ids = ['basic', 'lite', 'plus', 'pro', 'team'].map((key) => `price_${key}`).toSorted();
    // The mark this product's configuration had before metered prices joined it.
    const before = createHash('sha256')
      .update(JSON.stringify([ids.join(','), ['boost:false:true', 'team:true:false']]))
      .digest('hex');
    stripe.configurations.push({ id: 'bpc_old', metadata: { buffcore_payments_plans: before } });
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/ext/payments/accounts/${accountId}/portal`,
      headers: actAs(member),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().url).not.toContain('bpc_old');
    const made = new URLSearchParams(String(stripe.configurations.at(-1)?.sent));
    expect(made.get('features[subscription_update][enabled]')).toBe('false');
    expect(made.get('metadata[buffcore_payments_plans]')).not.toBe(before);
  });

  it('keeps the portal from switching plans with metered prices, under a new mark', () => {
    const prices = ['pro', 'plus'].map((key) => ({
      id: `price_${key}`,
      product: `prod_${key}`,
      amount: 100,
      currency: 'usd',
      interval: 'month' as const,
      every: 1,
    }));
    const plain = { pro: { name: 'p' }, plus: { name: 'q' } };
    const metered = { ...plain, pro: { name: 'p', metered: { 'pro-hours': { unit: 'u' } } } };
    expect(portalSwitches(prices, plain)).toBe(true);
    expect(portalSwitches(prices, metered)).toBe(false);
    expect(portalMark(prices, plain)).toBe('price_plus,price_pro');
    expect(portalMark(prices, metered)).not.toBe(portalMark(prices, plain));
  });

  it("sends with the meter's own payload keys, and marks a send Stripe's meter or price now refuses failed", async () => {
    const hours = stripe.meters.get('mtr_hours') as Record<string, unknown>;
    hours.customer_mapping = { event_payload_key: 'account', type: 'by_id' };
    hours.value_settings = undefined;
    try {
      await report({ key: 'own-keys' });
      await drainJobs(t.app);
      expect([...stripe.meterEvents.values()][0]).toMatchObject({
        'payload[account]': 'cus_1',
        'payload[value]': '3',
      });

      // The meter was switched off after the report: Stripe isn't sent it, and the row says so.
      hours.status = 'inactive';
      await report({ key: 'off-meter' });
      await expect(drainJobs(t.app)).rejects.toThrow();
    } finally {
      Object.assign(hours, hoursMeter);
    }
    // The price lost its meter after the report: the send is refused before Stripe is called.
    const proHours = stripe.prices.find((p) => p.lookup_key === 'pro-hours') as {
      recurring: Record<string, unknown>;
    };
    proHours.recurring = { ...proHours.recurring, meter: undefined };
    try {
      await report({ key: 'no-meter' });
      await expect(drainJobs(t.app)).rejects.toThrow();
    } finally {
      proHours.recurring = { ...proHours.recurring, meter: 'mtr_hours' };
    }
    expect(await usageRows()).toEqual([
      { key: 'own-keys', state: 'taken', attempts: 1, error: null },
      { key: 'off-meter', state: 'failed', attempts: 1, error: 'provider_error' },
      { key: 'no-meter', state: 'failed', attempts: 0, error: 'price_missing' },
    ]);
    expect(stripe.meterEvents.size).toBe(1);
  });

  it('sends nothing for a report that is gone, already taken, or whose account went', async () => {
    await sendUsage(t.app.ctx(), uuidv7());
    const { id } = await report({ key: 'went' });
    await sql('delete from payments_customers');
    await drainJobs(t.app);
    expect(await usageRows()).toEqual([
      { key: 'went', state: 'pending', attempts: 0, error: null },
    ]);
    await sql("update payments_usage set state = 'taken'");
    await sendUsage(t.app.ctx(), id);
    expect(stripe.meterEvents.size).toBe(0);
    await expect(report({ at: 'yesterday' as never })).rejects.toMatchObject({
      messageKey: 'payments.errors.usageTime',
    });
  });

  it('shows no amount while payments are off or for a tiered price, and a whole-cent rate as is', async () => {
    await report({ key: 'a', quantity: 4 });
    const billing = `/v1/ext/payments/accounts/${accountId}`;
    const usage = async () => (await get(billing, member)).json().usage[0];
    const proHours = stripe.prices.find((p) => p.lookup_key === 'pro-hours') as Record<
      string,
      unknown
    >;
    proHours.billing_scheme = 'tiered';
    expect(await usage()).toMatchObject({ quantity: 4, amount: null, currency: 'usd' });
    Object.assign(proHours, {
      billing_scheme: 'per_unit',
      unit_amount_decimal: null,
      unit_amount: 3,
    });
    expect(await usage()).toMatchObject({ amount: 12 });
    Object.assign(proHours, { unit_amount_decimal: '2.5', unit_amount: null });
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    try {
      expect(await usage()).toEqual({
        price: 'pro-hours',
        unit: 'Hours',
        quantity: 4,
        pending: 4,
        amount: null,
        currency: null,
      });
    } finally {
      vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    }
    // No customer at all: no usage.
    await sql('delete from payments_customers');
    expect((await get(billing, member)).json().usage).toEqual([]);
  });

  it("exports an account's usage reports, and deleting the account deletes them", async () => {
    const em = t.app.orm.em.fork();
    em.create(UsageEntity, {
      accountId,
      price: 'pro-hours',
      quantity: 2,
      at: new Date(),
      key: 'exported',
    });
    em.create(PaymentEntity, {
      accountId,
      stripeId: 'cs_usage_export',
      plan: 'pro',
      amount: 2900,
      currency: 'usd',
      status: 'paid',
    });
    await em.flush();
    const people = { accountId, userIds: [MINIMAL.member.id], emails: [], subjects: {} };
    const billing = (await exportPayments(t.app.ctx(), people)).json['payments/billing.json'];
    expect(billing.usage).toEqual([
      expect.objectContaining({
        price: 'pro-hours',
        quantity: 2,
        key: 'exported',
        state: 'pending',
        reportedAt: expect.any(Date),
        takenAt: null,
      }),
    ]);
    expect(billing.payments).toEqual([expect.objectContaining({ plan: 'pro', amount: 2900 })]);
    await deletePayments(t.app.ctx(), { ...people, anonymousId: 'anon' });
    await sql("delete from buffcore_jobs where name = 'payments.delete_customer'");
    expect(await usageRows()).toEqual([]);
  });

  it('records usage on a paid invoice as a paid line of its own type', async () => {
    stripe.invoices.set('in_usage', {
      id: 'in_usage',
      customer: 'cus_1',
      status: 'paid',
      attempt_count: 1,
      amount_due: 2908,
      amount_paid: 2908,
      total_taxes: [],
      currency: 'usd',
      status_transitions: { paid_at: Math.floor(Date.now() / 1000) },
      lines: {
        data: ['pro', 'pro-hours'].map((lookup, i) => ({
          id: `il_${i}`,
          amount: i ? 8 : 2900,
          currency: 'usd',
          pricing: { type: 'price_details', price_details: { price: `price_${lookup}` } },
          period: { start: 1_798_761_600, end: 1_801_440_000 },
        })),
        has_more: false,
      },
    });
    stripe.emit('invoice.paid', { id: 'in_usage' });
    await t.server.inject({ method: 'POST', url: '/v1/ext/payments/events' });
    await drainJobs(t.app);
    const lines = await paidLinesOf(t.app.orm.em.fork(), accountId);
    expect(lines.map(({ lineType, amount }) => ({ lineType, amount }))).toEqual([
      { lineType: 'plan', amount: 2900 },
      { lineType: 'usage', amount: 8 },
    ]);
    const events = await sql<{ props: Record<string, unknown> }>(
      "select props from events where name = 'payments.line_paid' order by id",
    );
    expect(events.map((e) => e.props.lineType)).toEqual(['plan', 'usage']);
  });

  it('no route, tool or offer reports usage: only server code can', () => {
    const writes = (payments.routes ?? [])
      .map((r) => r.route)
      .filter((r) => r.method !== 'GET')
      .map((r) => r.name);
    expect(writes.toSorted()).toEqual(
      ['change_items', 'check_events', 'open_portal', 'start_checkout'].toSorted(),
    );
    expect(payments.extension?.offers).toEqual(['payments.start_checkout']);
  });
});
