// @vitest-environment node
import { actAs, drainJobs, owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerEntity } from './entity.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { exportPayments, subscriptionOf } from './server.ts';
import { itemsLine } from './status.ts';
import { fakeStripe, price, TEST_KEY } from './test/fake-stripe.ts';
import {
  accountId,
  accountOwner,
  item,
  itemsApp,
  requestItems,
  resetItems,
  synced,
} from './test/items-app.ts';

describe('subscription price identities', () => {
  const stripe = fakeStripe();
  let t: TestApp;
  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    t = await itemsApp(stripe);
    for (const plan of ['plus', 'pro']) {
      const current = stripe.prices.find((entry) => entry.lookup_key === plan);
      if (current) current.product = 'prod_shared';
    }
  });
  beforeEach(async () => {
    await resetItems(t, stripe);
    await t.app.orm.em.fork().execute('delete from payments_payments');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });
  const row = () => t.app.orm.em.fork().findOneOrFail(CustomerEntity, { accountId });
  const sql = <R>(query: string) => t.app.orm.em.fork().execute<R[]>(query);
  const clearEvents = () => sql("delete from events where name like 'payments.%'");
  const noEvents = async () =>
    expect(
      await sql(
        "select props from events where name in ('payments.item_changed', 'payments.subscription_changed')",
      ),
    ).toEqual([]);
  const expectUnnamedRefusal = async () => {
    stripe.calls.length = 0;
    for (const locale of ['en', 'es']) {
      const res = await requestItems(
        t,
        [item('plus'), item('seats', 5)],
        true,
        accountOwner,
        locale,
      );
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toMatchObject({
        messageKey: 'payments.errors.unnamedItems',
        message: (locale === 'en' ? en : es)['payments.errors.unnamedItems'],
      });
    }
    expect(stripe.calls).toEqual([]);
  };
  const line = (plan: string, priceId: string, quantity = 1, lookup: string | null = plan) => ({
    id: `si_${priceId}`,
    quantity,
    price: {
      ...price(plan, 500, 'month'),
      id: priceId,
      lookup_key: lookup,
      product: 'prod_shared',
    },
  });
  const report = (lines: ReturnType<typeof line>[]) => {
    stripe.subscriptions.set('sub_1', {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'active',
      items: { data: lines },
    });
    return synced(t, stripe);
  };

  it.each(['plus', 'pro'])(
    'keeps a locked %s price by ID when plans share a product',
    async (plan) => {
      await report([line(plan, 'price_locked')]);
      await clearEvents();
      await report([line(plan, 'price_locked', 1, null)]);
      expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
        plan,
        status: 'active',
        items: [item(plan)],
      });
      expect((await row()).items).toEqual([{ ...item(plan), priceId: 'price_locked' }]);
      await noEvents();
      stripe.invoices.set('in_failed', {
        id: 'in_failed',
        customer: 'cus_1',
        status: 'open',
        attempt_count: 1,
        amount_due: 500,
        currency: 'usd',
      });
      stripe.emit('invoice.payment_failed', { id: 'in_failed' });
      await synced(t, stripe);
      expect(await sql('select plan, amount from payments_payments')).toEqual([
        { plan, amount: 500 },
      ]);
    },
  );

  it('changes seats and quantity while keeping retained price and item IDs', async () => {
    await report([line('seats', 'price_seats_locked', 3), line('plus', 'price_plus_locked')]);
    await report([
      line('seats', 'price_seats_locked', 3, null),
      line('plus', 'price_plus_locked', 1, null),
    ]);
    const res = await requestItems(t, [item('seats', 5), item('plus', 2)]);
    expect(res.statusCode, res.body).toBe(200);
    expect(Object.fromEntries(stripe.sent('/v1/subscriptions/sub_1'))).toEqual({
      'items[0][id]': 'si_price_seats_locked',
      'items[0][quantity]': '5',
      'items[1][id]': 'si_price_plus_locked',
      'items[1][quantity]': '2',
    });
    await synced(t, stripe);
    expect((await row()).items).toEqual([
      { ...item('seats', 5), priceId: 'price_seats_locked' },
      { ...item('plus', 2), priceId: 'price_plus_locked' },
    ]);
  });

  it('keeps pre-slice single-item access without a stored price ID', async () => {
    expect((await row()).items).toEqual([]);
    await report([line('plus', 'price_legacy', 1, null)]);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      items: [item('plus')],
    });
    expect((await row()).items).toEqual([{ ...item('plus'), priceId: 'price_legacy' }]);
    await noEvents();
  });

  it('keeps the legacy base plan when seats are added before the first Stripe report', async () => {
    stripe.subscriptions.set('sub_1', {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'active',
      items: { data: [line('plus', 'price_legacy', 1, null)] },
    });
    expect((await requestItems(t, [item('seats', 3), item('plus')])).statusCode).toBe(200);
    expect(Object.fromEntries(stripe.sent('/v1/subscriptions/sub_1'))).toEqual({
      'items[0][id]': 'si_price_legacy',
      'items[0][quantity]': '1',
      'items[1][price]': 'price_seats',
      'items[1][quantity]': '3',
    });
    await synced(t, stripe);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      status: 'active',
      items: [item('plus'), item('seats', 3)],
    });
    expect((await row()).items).toEqual([
      { ...item('plus'), priceId: 'price_legacy' },
      { ...item('seats', 3), priceId: 'price_seats' },
    ]);
    expect(await sql("select props from events where name = 'payments.item_changed'")).toEqual([
      { props: { plan: 'seats', from: 0, to: 3 } },
    ]);
    expect(
      await sql("select props from events where name = 'payments.subscription_changed'"),
    ).toEqual([]);
  });

  it('names the one legacy base price beside another item known by its stored price ID', async () => {
    await t.app.orm.em
      .fork()
      .nativeUpdate(
        CustomerEntity,
        { accountId },
        { items: [item('plus'), { ...item('seats', 3), priceId: 'price_seats_known' }] },
      );
    await report([
      line('seats', 'price_seats_known', 3, null),
      line('plus', 'price_legacy', 1, null),
    ]);
    expect((await row()).items).toEqual([
      { ...item('seats', 3), priceId: 'price_seats_known' },
      { ...item('plus'), priceId: 'price_legacy' },
    ]);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      items: [item('seats', 3), item('plus')],
    });
    await noEvents();
  });

  it('does not give the legacy name to an unnamed add-on when the base is already named', async () => {
    await report([line('plus', 'price_base'), line('seats', 'price_unseen', 3, null)]);
    expect((await row()).items).toEqual([
      { ...item('plus'), priceId: 'price_base' },
      { priceId: 'price_unseen', quantity: 3 },
    ]);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      items: [item('plus')],
    });
    await noEvents();
  });

  it('records an unnamed add-on first without guessing, losing base access or firing false events', async () => {
    await report([line('seats', 'price_seats_old', 3), line('plus', 'price_base')]);
    await clearEvents();
    await report([line('seats', 'price_unseen', 3, null), line('plus', 'price_base', 1, null)]);
    const saved = await row();
    expect(saved.plan).toBe('plus');
    expect(saved.items).toEqual([
      { priceId: 'price_unseen', quantity: 3 },
      { ...item('plus'), priceId: 'price_base' },
    ]);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      status: 'active',
      items: [item('plus')],
    });
    expect(await itemsLine(t.app.ctx())).toEqual({
      state: 'degraded',
      value: `${saved.id}: a price Payments can't name`,
    });
    await noEvents();
    // Public reads omit unnamed prices; privacy includes their quantities, without internal IDs.
    const exported = await exportPayments(t.app.ctx(), {
      accountId,
      userIds: [],
      emails: [],
      subjects: {},
    });
    expect(exported.json['payments/billing.json'].subscription?.items).toEqual([item('plus')]);
    expect(exported.json['payments/billing.json'].items).toEqual([{ quantity: 3 }, item('plus')]);
    expect(JSON.stringify(exported.json['payments/billing.json'])).not.toContain('price_');
    const billing = await t.server.inject({
      method: 'GET',
      url: `/v1/ext/payments/accounts/${accountId}`,
      headers: actAs(accountOwner),
    });
    expect(billing.json().subscription.items).toEqual([item('plus')]);
    await expectUnnamedRefusal();
  });

  it('refuses a fresh unnamed price that Stripe has not reported to Payments yet', async () => {
    await report([line('plus', 'price_base')]);
    const before = await row();
    stripe.subscriptions.set('sub_1', {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'active',
      items: {
        data: [line('seats', 'price_unseen', 3, null), line('plus', 'price_base', 1, null)],
      },
    });
    stripe.calls.length = 0;
    const res = await requestItems(t, [item('plus'), item('seats', 5)]);
    expect(res.statusCode).toBe(409);
    expect(res.json().messageKey).toBe('payments.errors.unnamedItems');
    expect(stripe.calls.filter((call) => call.method === 'POST')).toEqual([]);
    expect(await row()).toEqual(before);
  });

  it('keeps paid access and emits no change when only an unnamed swapped price remains', async () => {
    await report([line('plus', 'price_known')]);
    await clearEvents();
    await report([line('plus', 'price_different', 1, null)]);
    const saved = await row();
    expect(saved.plan).toBe('plus');
    expect(saved.items).toEqual([{ priceId: 'price_different', quantity: 1 }]);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      status: 'active',
      items: [],
    });
    expect(await itemsLine(t.app.ctx())).toEqual({
      state: 'degraded',
      value: `${saved.id}: a price Payments can't name`,
    });
    await noEvents();
    stripe.calls.length = 0;
    const changed = await requestItems(t, [item('plus')]);
    expect(changed.statusCode).toBe(409);
    expect(changed.json().messageKey).toBe('payments.errors.unnamedItems');
    expect(stripe.calls).toEqual([]);
    const exported = await exportPayments(t.app.ctx(), {
      accountId,
      userIds: [],
      emails: [],
      subjects: {},
    });
    expect(exported.json['payments/billing.json'].items).toEqual([{ quantity: 1 }]);
  });

  it('keeps the previous base when an unnamed base remains beside a named add-on', async () => {
    await report([line('plus', 'price_known')]);
    await clearEvents();
    await report([line('plus', 'price_different', 1, null), line('seats', 'price_seats', 3)]);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      status: 'active',
      items: [item('seats', 3)],
    });
    expect(
      await sql("select props from events where name = 'payments.subscription_changed'"),
    ).toEqual([]);
  });

  it('gives a new subscription on an unnamed price no earlier plan', async () => {
    await report([line('pro', 'price_known')]);
    stripe.subscriptions.set('sub_1', {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'canceled',
      items: { data: [line('pro', 'price_known')] },
    });
    await synced(t, stripe);
    stripe.subscriptions.set('sub_2', {
      id: 'sub_2',
      customer: 'cus_1',
      status: 'active',
      items: { data: [line('pro', 'price_custom', 1, null)] },
    });
    stripe.emit('customer.subscription.created', { id: 'sub_2' });
    const res = await t.server.inject({ method: 'POST', url: '/v1/ext/payments/events' });
    expect(res.statusCode).toBe(200);
    await drainJobs(t.app);
    expect((await row()).subscriptionId).toBe('sub_2');
    expect((await row()).plan).toBeNull();
    expect(await subscriptionOf(t.app.ctx(), accountId)).toBeNull();
  });

  it('follows subscription status while a price remains unnamed', async () => {
    await report([line('plus', 'price_known')]);
    await report([line('plus', 'price_different', 1, null)]);
    const sub = stripe.subscriptions.get('sub_1');
    stripe.subscriptions.set('sub_1', { ...sub, status: 'past_due' });
    await clearEvents();
    await synced(t, stripe);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'plus',
      status: 'past_due',
      items: [],
    });
    expect(
      await sql("select props from events where name = 'payments.subscription_changed'"),
    ).toEqual([{ props: { status: 'past_due' } }]);
  });

  it('does not apply the legacy fallback to several keyless items', async () => {
    await t.app.orm.em
      .fork()
      .nativeUpdate(CustomerEntity, { accountId }, { items: [item('seats', 3), item('plus')] });
    await report([line('seats', 'price_seats', 3, null), line('plus', 'price_base', 1, null)]);
    expect((await row()).plan).toBe('plus');
    expect((await row()).items).toEqual([
      { priceId: 'price_seats', quantity: 3 },
      { priceId: 'price_base', quantity: 1 },
    ]);
    expect(await sql("select props from events where name = 'payments.item_changed'")).toEqual([]);
  });

  it.each([0, 1000])('reads a provider quantity of %i at every door', async (quantity) => {
    await report([line('plus', 'price_legacy', quantity, null)]);
    const expected = { plan: 'plus', items: [item('plus', quantity)] };
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject(expected);
    const billing = await t.server.inject({
      method: 'GET',
      url: `/v1/ext/payments/accounts/${accountId}`,
      headers: actAs(accountOwner),
    });
    expect(billing.statusCode, billing.body).toBe(200);
    expect(billing.json().subscription).toMatchObject(expected);
    const list = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/ext/payments/subscriptions',
      headers: actAs(owner),
    });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().items).toEqual([expect.objectContaining(expected)]);
    expect((await requestItems(t, [item('plus', quantity)])).statusCode).toBe(400);
    expect((await requestItems(t, [item('plus', quantity)], false)).statusCode).toBe(400);
  });
});
