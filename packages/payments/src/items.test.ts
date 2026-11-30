// @vitest-environment node
import { actAs, owner, type TestApp } from '@buffcore/modules/testing';
import { reachableRoutes } from '@buffcore/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubscriptionItem } from './contract.ts';
import { CustomerEntity } from './entity.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { changeItems, subscriptionOf } from './server.ts';
import { fakeStripe, TEST_KEY } from './test/fake-stripe.ts';
import {
  accountId,
  accountOwner,
  agent,
  intake,
  item,
  itemsApp,
  machine,
  outsider,
  payer,
  requestItems,
  resetItems,
  synced,
  viewer,
} from './test/items-app.ts';

describe('subscription items', () => {
  const stripe = fakeStripe();
  let t: TestApp;
  const row = () => t.app.orm.em.fork().findOneOrFail(CustomerEntity, { accountId });
  const sql = <R>(query: string) => t.app.orm.em.fork().execute<R[]>(query);
  const writes = () => stripe.calls.filter((call) => call.method === 'POST');
  const noSubscription = () =>
    t.app.orm.em
      .fork()
      .nativeUpdate(
        CustomerEntity,
        { accountId },
        { subscriptionId: null, status: null, plan: null },
      );
  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    t = await itemsApp(stripe);
  });
  beforeEach(async () => resetItems(t, stripe));
  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });

  it.each([
    ['Owner', accountOwner],
    ['a role with the right', payer],
  ] as const)('lets the %s change items without writing the account row', async (_name, actor) => {
    const before = await row();
    const res = await requestItems(t, [item('plus', 3), item('seats', 4)], true, actor);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await row()).toEqual(before);
    expect(Object.fromEntries(stripe.sent('/v1/subscriptions/sub_1'))).toEqual({
      'items[0][id]': 'si_original',
      'items[0][quantity]': '3',
      'items[1][price]': 'price_seats',
      'items[1][quantity]': '4',
    });
    expect(
      stripe.calls.map((call) => [call.method ?? 'GET', new URL(call.url).pathname]),
    ).toContainEqual(['GET', '/v1/subscriptions/sub_1']);
    expect(await sql("select id from events where name = 'payments.item_changed'")).toEqual([]);
  });

  it.each([
    ['member without the right', viewer],
    ['machine key', machine],
    ['agent', agent],
    ['intake key', intake],
    ['member of another account', outsider],
    ['console operator Owner', owner],
  ] as const)('refuses a %s over HTTP and the exported action', async (_name, actor) => {
    const res = await requestItems(t, [item('plus', 2)], true, actor);
    expect(res.statusCode, res.body).toBe(403);
    await expect(
      changeItems(t.app.ctx({ actor }), accountId, [item('plus', 2)]),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(writes()).toEqual([]);
    expect((await row()).items).toEqual([]);
  });

  it('does not offer change_items through MCP discovery', () => {
    const routes = reachableRoutes(t.app, { ...machine, via: 'mcp' });
    expect(routes.map((found) => found.key)).not.toContain('payments.change_items');
  });

  it.each([
    { plan: 'plus', items: [item('plus')] },
    { plan: 'plus', extra: true },
    { items: [item('plus')], extra: true },
  ])('refuses an ambiguous or extra checkout body: %j', async (payload) => {
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/ext/payments/accounts/${accountId}/checkout`,
      headers: actAs(accountOwner),
      payload,
    });
    expect(res.statusCode).toBe(400);
    expect(stripe.calls).toEqual([]);
  });

  it('refuses extra fields on change_items', async () => {
    const res = await t.server.inject({
      method: 'PUT',
      url: `/v1/ext/payments/accounts/${accountId}/items`,
      headers: actAs(accountOwner),
      payload: { plan: 'plus', items: [item('plus')] },
    });
    expect(res.statusCode).toBe(400);
    expect(stripe.calls).toEqual([]);
  });

  it('uses the same exported action for the account Owner', async () => {
    expect(
      await changeItems(t.app.ctx({ actor: accountOwner }), accountId, [item('plus', 2)]),
    ).toEqual({ ok: true });
    expect((await row()).items).toEqual([]);
    expect(stripe.sent('/v1/subscriptions/sub_1').get('items[0][quantity]')).toBe('2');
  });

  const refusals: [string, SubscriptionItem[]][] = [
    ['basePlans', [item('plus'), item('pro')]],
    ['duplicatePlan', [item('plus'), item('plus')]],
    ['quantity', [item('pro', 2)]],
    ['unknownPlan', [item('unknown')]],
    ['unknownPlan', [item('constructor')]],
    ['oneOffItems', [item('credits'), item('seats')]],
    ['currency', [item('plus'), item('euro')]],
    ['interval', [item('plus'), item('annual')]],
    ['interval', [item('plus'), item('bimonth')]],
    ['noPrice', [item('missing')]],
  ];
  for (const change of [false, true]) {
    describe(change ? 'at the change' : 'at checkout', () => {
      it.each(refusals)('refuses %s with translated errors', async (key, items) => {
        const before = await row();
        const messageKey = `payments.errors.${key}` as keyof typeof en;
        for (const locale of ['en', 'es']) {
          const res = await requestItems(t, items, change, accountOwner, locale);
          expect(res.statusCode, res.body).toBe(key === 'unknownPlan' ? 404 : 409);
          expect(res.json().messageKey).toBe(messageKey);
          expect(res.json().message).toBe((locale === 'en' ? en : es)[messageKey]);
        }
        expect(writes()).toEqual([]);
        expect(await row()).toEqual(before);
      });

      it.each(
        [
          [],
          Array.from({ length: 11 }, () => item('seats')),
          [item('plus', 0)],
          [item('plus', 1000)],
          [item('plus', 1.5)],
          [item('')],
          [item('x'.repeat(65))],
        ].map((items) => ({ items })),
      )('checks the network bounds for $items', async ({ items }) => {
        expect((await requestItems(t, items, change)).statusCode).toBe(400);
        expect(stripe.calls).toEqual([]);
      });
    });
  }

  it.each(['absent', 'canceled', 'one-off'])(
    'refuses a change when the subscription is %s',
    async (state) => {
      if (state === 'absent') await t.app.orm.em.fork().nativeDelete(CustomerEntity, {});
      else
        await t.app.orm.em
          .fork()
          .nativeUpdate(
            CustomerEntity,
            { accountId },
            state === 'canceled' ? { status: 'canceled' } : { subscriptionId: null, status: null },
          );
      const res = await requestItems(t, [item('plus')]);
      expect(res.statusCode).toBe(409);
      expect(res.json().messageKey).toBe('payments.errors.noSubscription');
      expect(writes()).toEqual([]);
    },
  );

  it('refuses changing a subscription to a one-off price', async () => {
    const res = await requestItems(t, [item('credits')]);
    expect(res.statusCode).toBe(409);
    expect(res.json().messageKey).toBe('payments.errors.recurringItems');
    expect(writes()).toEqual([]);
  });

  it('checks the public helper input at the edge too', async () => {
    await expect(
      changeItems(t.app.ctx({ actor: accountOwner }), accountId, [item('plus', 0)]),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    expect(stripe.calls).toEqual([]);
  });

  it('buys a base plan with add-ons and quantities, and syncs every checkout item', async () => {
    await noSubscription();
    const items = [item('seats', 4), item('plus', 2), item('storage', 3)];
    const res = await requestItems(t, items, false);
    expect(res.statusCode, res.body).toBe(200);
    const form = stripe.sent('/v1/checkout/sessions');
    expect(form.get('mode')).toBe('subscription');
    expect(form.get('metadata[plan]')).toBe('plus');
    items.forEach(({ plan, quantity }, i) => {
      expect(form.get(`line_items[${i}][price]`)).toBe(`price_${plan}`);
      expect(form.get(`line_items[${i}][quantity]`)).toBe(String(quantity));
    });
    expect((await row()).items).toEqual([]);
    const checkout = [...stripe.checkouts.values()][0];
    stripe.subscriptions.set('sub_1', { ...checkout, id: 'sub_1', status: 'active' });
    await synced(t, stripe);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({ plan: 'plus', items });
    const again = await requestItems(t, items, false);
    expect(again.statusCode).toBe(409);
    expect(again.json().messageKey).toBe('payments.errors.subscribed');
  });

  it('still accepts a one-off plan alone with its quantity', async () => {
    const res = await requestItems(t, [item('credits', 2)], false);
    expect(res.statusCode).toBe(200);
    const form = stripe.sent('/v1/checkout/sessions');
    expect(form.get('mode')).toBe('payment');
    expect(form.get('line_items[0][quantity]')).toBe('2');
    expect(form.get('invoice_creation[enabled]')).toBe('true');
  });

  it.each(['legacy', 'synced'])('returns items at every read for a %s row', async (state) => {
    const items = state === 'legacy' ? [item('plus')] : [item('plus', 2), item('seats', 4)];
    if (state === 'synced') {
      await requestItems(t, items);
      await synced(t, stripe);
    }
    const expected = { plan: 'plus', items };
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject(expected);
    const billing = await t.server.inject({
      method: 'GET',
      url: `/v1/ext/payments/accounts/${accountId}`,
      headers: actAs(accountOwner),
    });
    expect(billing.json().subscription).toMatchObject(expected);
    const consoleRead = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/ext/payments/subscriptions',
      headers: actAs(owner),
    });
    expect(consoleRead.json().items).toEqual([expect.objectContaining(expected)]);
    expect((await row()).items).toEqual(
      state === 'legacy'
        ? []
        : items.map((entry) => ({ ...entry, priceId: `price_${entry.plan}` })),
    );
  });

  it('keeps card, cancellation and receipts in the portal, with item changes in Payments', async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/ext/payments/accounts/${accountId}/portal`,
      headers: actAs(accountOwner),
    });
    expect(res.statusCode, res.body).toBe(200);
    const sent = new URLSearchParams(String(stripe.configurations.at(-1)?.sent));
    expect(sent.get('features[subscription_update][enabled]')).toBe('false');
    expect(sent.get('features[payment_method_update][enabled]')).toBe('true');
    expect(sent.get('features[subscription_cancel][enabled]')).toBe('true');
    expect(sent.get('features[invoice_history][enabled]')).toBe('true');
  });

  it('rewrites only from Stripe, emits each difference once, and keeps the base plan', async () => {
    await requestItems(t, [item('seats', 4), item('plus', 2)]);
    await synced(t, stripe);
    const before = await row();
    await sql("delete from events where name like 'payments.%'");
    const res = await requestItems(t, [item('seats', 6), item('storage', 3), item('pro')]);
    expect(res.statusCode).toBe(200);
    expect(await row()).toEqual(before);
    const sent = stripe.sent('/v1/subscriptions/sub_1');
    expect(sent.get('items[0][deleted]')).toBe('true');
    expect(sent.has('proration_behavior')).toBe(false);
    // Stripe may report a newer state than the requested quantities.
    const sub = stripe.subscriptions.get('sub_1');
    if (!sub) throw new Error('Expected the changed Stripe subscription');
    const lines = (sub.items as { data: Record<string, unknown>[] }).data;
    const seats = lines.find(
      (line) => (line.price as { lookup_key: string }).lookup_key === 'seats',
    );
    if (!seats) throw new Error('Expected the seats item');
    seats.quantity = 7;
    await synced(t, stripe);
    const expected = { plan: 'pro', items: [item('seats', 7), item('storage', 3), item('pro')] };
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject(expected);
    const events = await sql<{ props: object; subject_id: string; subject_type: string }>(
      "select props, subject_id, subject_type from events where name = 'payments.item_changed' order by props->>'plan'",
    );
    expect(events).toEqual(
      [
        { plan: 'plus', from: 2, to: 0 },
        { plan: 'pro', from: 0, to: 1 },
        { plan: 'seats', from: 4, to: 7 },
        { plan: 'storage', from: 0, to: 3 },
      ].map((props) => ({ props, subject_id: before.id, subject_type: 'payments_customer' })),
    );
    expect(
      await sql("select id from events where name = 'payments.subscription_changed'"),
    ).toHaveLength(1);
    await synced(t, stripe);
    expect(await sql("select id from events where name = 'payments.item_changed'")).toHaveLength(4);
    expect((await row()).items).toEqual(
      expected.items.map((entry) => ({ ...entry, priceId: `price_${entry.plan}` })),
    );
  });

  it('supports all add-ons, using the first item as the compatibility plan', async () => {
    await requestItems(t, [item('seats', 2), item('storage')]);
    await synced(t, stripe);
    expect(await subscriptionOf(t.app.ctx(), accountId)).toMatchObject({
      plan: 'seats',
      items: [item('seats', 2), item('storage')],
    });
  });

  it('reports quantity changes without a subscription status change', async () => {
    await requestItems(t, [item('plus', 2)]);
    await synced(t, stripe);
    expect(await sql("select props from events where name = 'payments.item_changed'")).toEqual([
      { props: { plan: 'plus', from: 1, to: 2 } },
    ]);
    expect(await sql("select id from events where name = 'payments.subscription_changed'")).toEqual(
      [],
    );
  });
});
