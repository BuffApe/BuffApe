// @vitest-environment node
// The payments extension in a product's composition, against a fake Stripe: plans with Stripe's
// prices, Checkout for a subscription and a one-off payment, the portal, Stripe's events read
// once each in order (a change of plan, a failed payment and its retry), the console's reads,
// test mode by default, and privacy's export and delete (which deletes the customer at Stripe).

import { defineProduct } from '@buffcore/config';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  member,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import { BUFFCORE_VERSION } from '@buffcore/server';
import { drainJobs } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import payments, { deletePayments, exportPayments, paymentOf, subscriptionOf } from './server.ts';
import { eventsLine, READ_LATE_MS, readKey } from './status.ts';
import { fakeStripe, price, TEST_KEY } from './test/fake-stripe.ts';

const product = defineProduct({
  name: 'Ledger',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['api-keys'],
  extensions: {
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
  },
});
const settings = {
  payments: {
    plans: {
      plus: { name: 'ledger.plus', description: 'ledger.plusAbout' },
      pro: { name: 'ledger.pro' },
      credits: { name: 'ledger.credits' },
      gold: { name: 'ledger.gold' },
    },
  },
};
const catalogs = [
  {
    en: {
      'ledger.plus': 'Plus',
      'ledger.plusAbout': 'More of it',
      'ledger.pro': 'Pro',
      'ledger.credits': 'Credits',
      'ledger.gold': 'Gold',
    },
    es: { 'ledger.plus': 'Plus' },
  },
];
const account = MINIMAL.account.id;
const machine = {
  kind: 'client',
  id: 'k1',
  roles: ['owner'],
  via: 'api-key',
  credentialId: 'k1',
} as const;
const stranger = {
  kind: 'member',
  id: '01928c6e-0000-7000-8000-000000000099',
  accountIds: ['01928c6e-0000-7000-8000-000000000098'],
} as const;

describe('payments', () => {
  let t: TestApp;
  const stripe = fakeStripe();
  beforeAll(async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    stripe.prices.push(
      price('plus', 900, 'month'),
      price('pro', 2900, 'month'),
      price('credits', 500, null),
    );
    t = await createProductTestApp(
      { product, modules: [...buffcoreModules(product), payments], settings, catalogs },
      { http: stripe.http },
    );
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
  });

  const call = (method: 'GET' | 'POST', url: string, as: object = member, payload?: object) =>
    t.server.inject({ method, url, headers: actAs(as as never), ...(payload ? { payload } : {}) });
  const billing = (as: object = member) => call('GET', `/v1/ext/payments/accounts/${account}`, as);
  const checkout = (plan: string, as: object = member) =>
    call('POST', `/v1/ext/payments/accounts/${account}/checkout`, as, { plan });
  const portal = () => call('POST', `/v1/ext/payments/accounts/${account}/portal`);
  /** Stripe's webhook, as Stripe sends it: the body is never read. */
  const delivered = async () => {
    const res = await t.server.inject({
      method: 'POST',
      url: '/v1/ext/payments/events',
      payload: { id: 'evt_forged', type: 'invoice.paid' },
    });
    expect(res.json()).toEqual({ ok: true });
    await drainJobs(t.app);
  };
  const sql = <R>(query: string, params: unknown[] = []) =>
    t.app.orm.em.fork().execute<R[]>(query, params);
  const session = (over: Record<string, unknown>) => ({
    id: 'cs_sub',
    customer: 'cus_1',
    customer_details: { email: 'mia@example.test' },
    metadata: { plan: 'plus' },
    subscription: null,
    payment_status: 'paid',
    amount_total: 900,
    currency: 'usd',
    ...over,
  });
  const subscription = (over: Record<string, unknown> = {}, lookup = 'plus') => ({
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    cancel_at_period_end: false,
    cancel_at: null,
    items: {
      data: [
        { current_period_end: 1_798_761_600, price: { id: `price_${lookup}`, lookup_key: lookup } },
      ],
    },
    ...over,
  });

  it("shows the account's plans with Stripe's prices, in the reader's language", async () => {
    const res = await billing();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      mode: 'test',
      plans: [
        {
          key: 'plus',
          name: 'Plus',
          description: 'More of it',
          price: { amount: 900, currency: 'usd', interval: 'month', every: 1 },
        },
        {
          key: 'pro',
          name: 'Pro',
          description: null,
          price: { amount: 2900, currency: 'usd', interval: 'month', every: 1 },
        },
        {
          key: 'credits',
          name: 'Credits',
          description: null,
          price: { amount: 500, currency: 'usd', interval: null, every: 1 },
        },
        { key: 'gold', name: 'Gold', description: null, price: null },
      ],
      subscription: null,
      failed: null,
      paid: [],
      usage: [],
    });
    const lookup = new URL(stripe.calls[0]?.url ?? '');
    expect(lookup.searchParams.getAll('lookup_keys[]')).toEqual(['plus', 'pro', 'credits', 'gold']);
    // Another account's member holds no right here; machines and the console get no door.
    expect((await billing(stranger)).statusCode).toBe(403);
    expect((await billing(machine)).statusCode).toBe(403);
  });

  it("opens Checkout for a plan, for the account's own customer at Stripe, no card", async () => {
    // No customer yet: the portal has nothing to show.
    expect((await portal()).json().messageKey).toBe('payments.errors.noCustomer');
    const res = await checkout('plus');
    expect(res.json()).toEqual({
      url: expect.stringMatching(/^https:\/\/checkout\.stripe\.com\//),
    });
    // The account's customer is made first, once, with its account in Stripe's metadata.
    const made = stripe.calls.filter((c) => c.url.endsWith('/v1/customers'));
    expect(made).toHaveLength(1);
    expect(made[0]?.headers?.['idempotency-key']).toBe(`customer-${account}`);
    expect(Object.fromEntries(stripe.sent('/v1/customers'))).toEqual({
      'metadata[account_id]': account,
      'metadata[product]': 'Ledger',
    });
    const sent = stripe.sent('/v1/checkout/sessions');
    expect(Object.fromEntries(sent)).toEqual({
      mode: 'subscription',
      'line_items[0][price]': 'price_plus',
      'line_items[0][quantity]': '1',
      customer: 'cus_1',
      'metadata[plan]': 'plus',
      success_url: 'http://localhost:4302/payments?paid=plus',
      cancel_url: 'http://localhost:4302/payments',
    });
    // Back again before paying, it is the same customer.
    expect((await checkout('plus')).statusCode).toBe(200);
    expect(stripe.calls.filter((c) => c.url.endsWith('/v1/customers'))).toHaveLength(1);
    expect((await checkout('nope')).statusCode).toBe(404);
    const missing = await checkout('gold');
    expect(missing.statusCode).toBe(409);
    expect(missing.json().messageKey).toBe('payments.errors.noPrice');
  });

  it("reads Stripe's events: the finished Checkout makes the account's subscription", async () => {
    // As Stripe orders them: the subscription first, the finished Checkout last.
    stripe.subscriptions.set('sub_1', subscription());
    stripe.emit('customer.subscription.created', { id: 'sub_1' });
    stripe.emit('checkout.session.completed', session({ subscription: 'sub_1' }));
    // A customer payments don't know (another product on the Stripe account), a plan they don't
    // offer, and an event they don't read.
    stripe.emit('checkout.session.completed', session({ customer: 'cus_other' }));
    stripe.emit('checkout.session.completed', session({ metadata: { plan: 'gone' } }));
    stripe.emit('customer.created', { id: 'cus_1' });
    await delivered();
    expect(await sql('select email from payments_customers')).toEqual([
      { email: 'mia@example.test' },
    ]);
    expect((await billing()).json()).toMatchObject({
      subscription: {
        plan: 'plus',
        items: [{ plan: 'plus', quantity: 1 }],
        status: 'active',
        periodEnd: '2027-01-01T00:00:00.000Z',
        ending: false,
      },
    });
    const changed = await sql<{ status: string }>(
      "select props->>'status' as status from events where name = 'payments.subscription_changed'",
    );
    expect(changed).toEqual([{ status: 'active' }]);
    expect(await subscriptionOf(t.app.ctx(), account)).toMatchObject({ plan: 'plus' });
    expect(await subscriptionOf(t.app.ctx(), MINIMAL.owner.id)).toBeNull();
    // An event read again is skipped by its ID (the cursor moved back to the first)…
    const once = "select id from events where name = 'payments.subscription_changed'";
    await sql(
      "update payments_events set at = now() + interval '1 hour' where id = (select id from payments_events order by at limit 1)",
    );
    await delivered();
    expect(await sql(once)).toHaveLength(1);
    // …and with every ID gone, applying them again changes nothing.
    await sql('delete from payments_events');
    await delivered();
    expect(await sql(once)).toHaveLength(1);
  });

  it('sends a subscribed account to the portal to change plan, and follows the change', async () => {
    const again = await checkout('pro');
    expect(again.statusCode).toBe(409);
    expect(again.json().messageKey).toBe('payments.errors.subscribed');
    expect((await portal()).json()).toEqual({
      url: 'https://billing.stripe.com/p/session/cus_1/bpc_1',
    });
    expect(Object.fromEntries(stripe.sent('/v1/billing_portal/sessions'))).toEqual({
      customer: 'cus_1',
      return_url: 'http://localhost:4302/payments',
      configuration: 'bpc_1',
    });
    // The portal's configuration lists the recurring plans to switch between; the one-off is not.
    const config = new URLSearchParams(String(stripe.configurations[0]?.sent));
    const products = (i: number) => [
      config.get(`features[subscription_update][products][${i}][product]`),
      config.getAll(`features[subscription_update][products][${i}][prices][]`),
    ];
    expect([products(0), products(1)]).toEqual([
      ['prod_plus', ['price_plus']],
      ['prod_pro', ['price_pro']],
    ]);
    expect(config.get('features[subscription_update][products][2][product]')).toBeNull();
    expect(config.get('features[subscription_update][enabled]')).toBe('true');
    expect(config.get('features[subscription_cancel][mode]')).toBe('at_period_end');
    // The same plans reuse it; a plan's new price makes another.
    expect((await portal()).json().url).toMatch(/\/bpc_1$/);
    stripe.prices.push({ ...price('pro', 3900, 'month'), id: 'price_pro_2' });
    stripe.prices.splice(1, 1);
    expect((await portal()).json().url).toMatch(/\/bpc_2$/);
    expect(stripe.configurations).toHaveLength(2);

    stripe.customers.set('cus_1', { id: 'cus_1', email: 'mia.new@example.test' });
    stripe.subscriptions.set('sub_1', subscription({ cancel_at_period_end: true }, 'pro'));
    stripe.emit('customer.subscription.updated', { id: 'sub_1' });
    await delivered();
    expect((await billing()).json().subscription).toMatchObject({ plan: 'pro', ending: true });
    expect(await sql('select email from payments_customers')).toEqual([
      { email: 'mia.new@example.test' },
    ]);
  });

  it('shows a failed payment to the account and the Owner until a retry pays it', async () => {
    stripe.invoices.set('in_1', {
      id: 'in_1',
      customer: 'cus_1',
      status: 'open',
      attempt_count: 1,
      amount_due: 2900,
      currency: 'usd',
    });
    stripe.subscriptions.set('sub_1', subscription({ status: 'past_due' }, 'pro'));
    stripe.emit('invoice.payment_failed', { id: 'in_1' });
    stripe.emit('customer.subscription.updated', { id: 'sub_1' });
    await delivered();
    const mine = (await billing()).json();
    expect(mine.subscription.status).toBe('past_due');
    expect(mine.failed).toMatchObject({ plan: 'pro', amount: 2900, status: 'failed' });
    expect(await sql("select id from events where name = 'payments.payment_failed'")).toHaveLength(
      1,
    );

    const failed = await call('GET', '/v1/admin/ext/payments/failed', owner);
    expect(failed.json().items).toEqual([
      expect.objectContaining({ accountId: account, email: 'mia.new@example.test', amount: 2900 }),
    ]);
    const audits = await sql(
      "select id from audit_log where action = 'payments.list_failed_payments'",
    );
    expect(audits.length).toBeGreaterThan(0);
    expect((await call('GET', '/v1/admin/ext/payments/failed', member)).statusCode).toBe(403);
    const overview = await call('GET', '/v1/admin/ext/payments/overview', owner);
    expect(overview.json()).toMatchObject({
      mode: 'test',
      counts: { active: 0, pastDue: 1, canceled: 0, failed: 1 },
    });
    expect(overview.json().plans).toHaveLength(4);

    // Stripe's retry pays it, and another failed one is voided: nothing is owed, they leave the lists.
    stripe.invoices.set('in_2', { ...stripe.invoices.get('in_1'), id: 'in_2' });
    stripe.emit('invoice.payment_failed', { id: 'in_2' });
    await delivered();
    expect((await call('GET', '/v1/admin/ext/payments/failed', owner)).json().items).toHaveLength(
      2,
    );
    stripe.invoices.set('in_1', { ...stripe.invoices.get('in_1'), status: 'paid' });
    stripe.invoices.set('in_2', { ...stripe.invoices.get('in_2'), status: 'void' });
    stripe.subscriptions.set('sub_1', subscription({}, 'pro'));
    stripe.emit('invoice.paid', { id: 'in_1' });
    stripe.emit('invoice.voided', { id: 'in_2' });
    stripe.emit('customer.subscription.updated', { id: 'sub_1' });
    // A subscription and an invoice Stripe no longer has are skipped.
    stripe.emit('customer.subscription.updated', { id: 'sub_gone' });
    stripe.emit('invoice.payment_failed', { id: 'in_gone' });
    await delivered();
    expect((await billing()).json()).toMatchObject({
      failed: null,
      subscription: { status: 'active' },
    });
    expect((await call('GET', '/v1/admin/ext/payments/failed', owner)).json().items).toEqual([]);
    const subs = await call('GET', '/v1/admin/ext/payments/subscriptions?limit=1', owner);
    expect(subs.json()).toEqual({
      items: [
        expect.objectContaining({ plan: 'pro', status: 'active', email: 'mia.new@example.test' }),
      ],
      nextCursor: null,
    });
  });

  it('takes a one-off payment once, with its event, for the product to act on', async () => {
    expect((await checkout('credits')).statusCode).toBe(200);
    const sent = stripe.sent('/v1/checkout/sessions');
    expect(sent.get('mode')).toBe('payment');
    expect(sent.get('customer')).toBe('cus_1');
    expect(sent.get('invoice_creation[enabled]')).toBe('true');
    const credits = {
      id: 'cs_credits',
      amount_total: 500,
      metadata: { plan: 'credits', product: 'Ledger' },
    };
    // Paid by a bank debit, it is paid only when the money settles.
    stripe.emit('checkout.session.completed', session({ ...credits, payment_status: 'unpaid' }));
    await delivered();
    expect((await billing()).json().paid).toEqual([]);
    stripe.emit('checkout.session.async_payment_succeeded', session(credits));
    await delivered();
    expect((await billing()).json().paid).toEqual(['credits']);
    const [paid] = await sql<{ subject_id: string }>(
      "select subject_id from events where name = 'payments.paid'",
    );
    expect(await paymentOf(t.app.ctx(), paid?.subject_id ?? '')).toMatchObject({
      accountId: account,
      plan: 'credits',
      amount: 500,
      status: 'paid',
    });
    expect(await paymentOf(t.app.ctx(), MINIMAL.account.id)).toBeNull();
  });

  it("pages through many events, and answers Stripe's refusal 502", async () => {
    for (let i = 0; i < 105; i++) stripe.emit('invoice.paid', { id: `in_none_${i}` });
    await delivered();
    const [count] = await sql<{ n: number }>('select count(*)::int as n from payments_events');
    expect(count?.n).toBeGreaterThan(105);
    stripe.refuse(500);
    const refused = await billing();
    expect(refused.statusCode).toBe(502);
    expect(refused.json().messageKey).toBe('payments.errors.provider');
  });

  it('is off without a key, and refuses a live key the product did not allow', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    const off = (await billing()).json();
    expect(off.mode).toBe('off');
    expect(off.plans.map((p: { price: unknown }) => p.price)).toEqual([null, null, null, null]);
    expect((await checkout('plus')).statusCode).toBe(503);
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_made_up');
    expect((await billing()).json().mode).toBe('refused');
    expect((await portal()).json().messageKey).toBe('payments.errors.off');
    await delivered(); // reads nothing
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
  });

  it("says on Status when Stripe's events were last read: unknown, healthy, down when late, off", async () => {
    const line = () => eventsLine(t.app.ctx());
    await t.app.redis.del(readKey(t.app));
    expect(await line()).toEqual({ state: 'unknown', value: 'Test mode', lastSeenAt: null });
    await delivered();
    const read = await line();
    expect(read).toMatchObject({ state: 'healthy', value: 'Test mode' });
    expect(Date.now() - Date.parse(read.lastSeenAt ?? '')).toBeLessThan(60_000);
    const late = new Date(Date.now() - READ_LATE_MS - 60_000).toISOString();
    await t.app.redis.set(readKey(t.app), late);
    expect(await line()).toEqual({ state: 'down', value: 'Test mode', lastSeenAt: late });
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    expect(await line()).toEqual({ state: 'off' });
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_made_up');
    expect(await line()).toEqual({ state: 'down', value: 'Live key refused' });
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    // On Operations › Status, under payments' name, opening its screen.
    const status = await call('GET', '/v1/admin/ops/status', owner);
    expect(status.json().modules).toEqual([
      {
        key: 'payments',
        name: 'Payments',
        lines: [
          {
            key: 'payments.events',
            name: 'Stripe events',
            state: 'down',
            value: 'Test mode',
            lastSeenAt: late,
            screen: '/ext/payments',
          },
          {
            key: 'payments.items',
            name: 'Subscription items',
            state: 'healthy',
            screen: '/ext/payments',
          },
        ],
      },
    ]);
  });

  it("exports the account's billing, and deleting it deletes the customer at Stripe", async () => {
    const people = { accountId: account, userIds: [MINIMAL.member.id], emails: [], subjects: {} };
    const exported = await exportPayments(t.app.ctx(), people);
    expect(exported.json['payments/billing.json']).toMatchObject({
      email: 'mia@example.test',
      subscription: { plan: 'pro' },
      payments: [{ status: 'paid', plan: 'credits', amount: 500 }],
    });
    expect(exported.json['payments/billing.json'].subscription?.items).toEqual([
      { plan: 'pro', quantity: 1 },
    ]);
    await deletePayments(t.app.ctx(), { ...people, anonymousId: 'anon' });
    await drainJobs(t.app);
    expect(stripe.deleted).toEqual(['cus_1']);
    expect((await exportPayments(t.app.ctx(), people)).json['payments/billing.json']).toEqual({
      email: null,
      subscription: null,
      items: [],
      payments: [],
      lines: [],
      usage: [],
    });
    expect(await deletePayments(t.app.ctx(), { ...people, anonymousId: 'anon' })).toEqual({});
  });
});
