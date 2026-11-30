// @vitest-environment node
import { uuidv7 } from '@buffcore/db';
import { actAs, owner, type TestApp } from '@buffcore/modules/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubscriptionItem } from './contract.ts';
import { CustomerEntity } from './entity.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { settingsOfPayments } from './settings.ts';
import { itemsLine } from './status.ts';
import { fakeStripe, TEST_KEY } from './test/fake-stripe.ts';
import { accountId, accountOwner, item, itemsApp, resetItems, synced } from './test/items-app.ts';

describe('item rules at the portal and on Status', () => {
  const stripe = fakeStripe();
  let t: TestApp;
  let originalPlans: ReturnType<typeof settingsOfPayments>['plans'];
  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    t = await itemsApp(stripe);
    originalPlans = structuredClone(settingsOfPayments(t.app).plans);
  });
  beforeEach(async () => {
    settingsOfPayments(t.app).plans = structuredClone(originalPlans);
    stripe.configurations.length = 0;
    await resetItems(t, stripe);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });
  const row = () => t.app.orm.em.fork().findOneOrFail(CustomerEntity, { accountId });
  const line = () => itemsLine(t.app.ctx());
  const portal = async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: `/v1/ext/payments/accounts/${accountId}/portal`,
      headers: actAs(accountOwner),
    });
    expect(res.statusCode, res.body).toBe(200);
    return stripe.sent('/v1/billing_portal/configurations');
  };
  const report = (items: SubscriptionItem[]) => {
    stripe.subscriptions.set('sub_1', {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'active',
      items: {
        data: items.map(({ plan, quantity }, i) => ({
          id: `si_${i}`,
          price: { id: `price_${plan}`, lookup_key: plan },
          quantity,
        })),
      },
    });
    return synced(t, stripe);
  };

  it.each(['quantity', 'addOn'] as const)(
    'turns switching off for %s and replaces an older portal configuration',
    async (flag) => {
      const settings = settingsOfPayments(t.app);
      settings.plans = {
        plus: { name: 'test.plus' },
        pro: { name: 'test.pro' },
        credits: { name: 'test.credits' },
      };
      const old = await portal();
      expect(old.get('features[subscription_update][enabled]')).toBe('true');
      const oldMark = old.get('metadata[buffcore_payments_plans]');
      const credits = settings.plans.credits;
      if (!credits) throw new Error('Expected credits');
      credits[flag] = true;
      const made = await portal();
      expect(made.get('features[subscription_update][enabled]')).toBe('false');
      expect(made.get('metadata[buffcore_payments_plans]')).not.toBe(oldMark);
      expect(stripe.configurations).toHaveLength(2);
      for (const feature of ['invoice_history', 'payment_method_update', 'subscription_cancel'])
        expect(made.get(`features[${feature}][enabled]`)).toBe('true');
      expect(made.get('features[subscription_cancel][mode]')).toBe('at_period_end');
      await portal();
      expect(stripe.configurations).toHaveLength(2);
      credits[flag] = false;
      await portal();
      expect(stripe.configurations).toHaveLength(2);
      expect(stripe.sent('/v1/billing_portal/sessions').get('configuration')).toBe('bpc_1');
    },
  );

  it('changes the mark when item settings change while switching remains disabled', async () => {
    const first = (await portal()).get('metadata[buffcore_payments_plans]');
    const plans = settingsOfPayments(t.app).plans;
    if (!plans.plus) throw new Error('Expected plus');
    plans.plus.quantity = false;
    const second = await portal();
    expect(second.get('metadata[buffcore_payments_plans]')).not.toBe(first);
    expect(second.get('features[subscription_update][enabled]')).toBe('false');
    expect(stripe.configurations).toHaveLength(2);
  });

  const broken: [string, SubscriptionItem[]][] = [
    ['quantity', [item('pro', 3)]],
    ['basePlans', [item('plus'), item('pro')]],
    ['duplicatePlan', [item('plus'), item('plus')]],
  ];
  it.each(broken)(
    'records a dashboard edit exactly and degrades Status for %s without changing Stripe',
    async (rule, items) => {
      await report(items);
      const saved = await row();
      expect(saved.items).toEqual(
        items.map((entry) => ({ ...entry, priceId: `price_${entry.plan}` })),
      );
      const stripeBefore = structuredClone(stripe.subscriptions.get('sub_1'));
      const calls = stripe.calls.length;
      expect(await line()).toEqual({
        state: 'degraded',
        value: `${saved.id}: ${en[`payments.errors.${rule}` as keyof typeof en]}`,
      });
      expect(stripe.calls).toHaveLength(calls);
      expect(
        stripe.calls.filter((call) => call.method === 'POST' || call.method === 'DELETE'),
      ).toEqual([]);
      expect(stripe.subscriptions.get('sub_1')).toEqual(stripeBefore);
      expect((await row()).items).toEqual(
        items.map((entry) => ({ ...entry, priceId: `price_${entry.plan}` })),
      );
    },
  );

  it('is healthy for valid and legacy rows, and ignores canceled subscriptions', async () => {
    expect(await line()).toEqual({ state: 'healthy' });
    await report([item('plus', 3), item('seats', 2)]);
    expect(await line()).toEqual({ state: 'healthy' });
    await report([item('pro', 3)]);
    await t.app.orm.em.fork().nativeUpdate(CustomerEntity, { accountId }, { status: 'canceled' });
    expect(await line()).toEqual({ state: 'healthy' });
  });

  it('accepts retired plans on Status while still finding another configured plan’s violation', async () => {
    await report([item('retired', 3)]);
    expect(await line()).toEqual({ state: 'healthy' });
    await report([item('retired', 3), item('pro', 3)]);
    expect(await line()).toEqual({
      state: 'degraded',
      value: `${(await row()).id}: ${en['payments.errors.quantity']}`,
    });
  });

  it.each(['valid', 'invalid'])(
    'reads at most 1,000 rows and reports at least for a larger %s set',
    async (state) => {
      const em = t.app.orm.em.fork();
      await em.execute(`insert into payments_customers (id, account_id, customer_id, plan, status)
      select gen_random_uuid(), gen_random_uuid(), 'cus_limit_' || n, 'plus', 'active'
      from generate_series(1, 1000) as n`);
      if (state === 'invalid')
        await em.execute(
          `update payments_customers set plan = 'pro', items = '[{"plan":"pro","quantity":3}]'::jsonb`,
        );
      const ctx = t.app.ctx();
      const read = vi.spyOn(ctx.em, 'findAndCount');
      const status = await itemsLine(ctx);
      expect(read.mock.calls[0]?.[2]).toMatchObject({ limit: 1000 });
      expect((await read.mock.results[0]?.value)?.[0]).toHaveLength(1000);
      expect(status.state).toBe(state === 'valid' ? 'unknown' : 'degraded');
      expect(status.value?.toLowerCase()).toContain('at least');
      if (state === 'invalid') expect(status.value).toContain('1,000 needing review');
    },
  );

  it('names only the first row, counts all live problems, and translates the operator line', async () => {
    await report([item('pro', 3)]);
    const first = await row();
    const em = t.app.orm.em.fork();
    em.create(CustomerEntity, {
      accountId: uuidv7(),
      customerId: 'cus_second',
      subscriptionId: 'sub_second',
      plan: 'pro',
      status: 'past_due',
      items: [item('pro', 4)],
      email: 'never-show@example.test',
    });
    await em.flush();
    const res = await t.server.inject({
      method: 'GET',
      url: '/v1/admin/ops/status',
      headers: { ...actAs(owner), 'accept-language': 'es' },
    });
    expect(res.statusCode, res.body).toBe(200);
    const payments = res
      .json()
      .modules.find((module: { key: string }) => module.key === 'payments');
    const status = payments.lines.find((entry: { key: string }) => entry.key === 'payments.items');
    expect(status).toMatchObject({
      state: 'degraded',
      name: es['payments.status.items'],
      value: `${first.id}: ${es['payments.errors.quantity']} (2 suscripciones necesitan revisión)`,
    });
    expect(status.value).not.toContain('never-show@example.test');
  });

  it('is off while payments are off and down with a refused live key', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    expect(await line()).toEqual({ state: 'off' });
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_made_up');
    expect(await line()).toEqual({ state: 'down', value: 'Live key refused' });
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    expect(stripe.calls).toEqual([]);
  });
});
