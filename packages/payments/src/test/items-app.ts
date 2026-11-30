import { defineProduct } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import {
  actAs,
  createProductTestApp,
  drainJobs,
  MINIMAL,
  member,
  type TestApp,
} from '@buffcore/modules/testing';
import { type Actor, BUFFCORE_VERSION } from '@buffcore/server';
import type { SubscriptionItem } from '../contract.ts';
import { CustomerEntity } from '../entity.ts';
import payments from '../server.ts';
import { type fakeStripe, price } from './fake-stripe.ts';

export const accountId = MINIMAL.account.id;
export const accountOwner = member;
export const payer: Actor = { kind: 'member', id: uuidv7(), accountIds: [accountId] };
export const viewer: Actor = { kind: 'member', id: uuidv7(), accountIds: [accountId] };
export const machine: Actor = {
  ...member,
  kind: 'client',
  via: 'api-key',
  credentialId: 'test-key',
};
export const agent: Actor = { kind: 'agent', id: 'test.billing' };
export const intake: Actor = { ...machine, intakeOf: 'payments' };
const otherAccount = uuidv7();
export const outsider: Actor = { kind: 'member', id: MINIMAL.owner.id, accountIds: [otherAccount] };
export const item = (plan: string, quantity = 1): SubscriptionItem => ({ plan, quantity });
const plans = {
  plus: { name: 'test.plus', quantity: true },
  pro: { name: 'test.pro' },
  seats: { name: 'test.seats', addOn: true, quantity: true },
  storage: { name: 'test.storage', addOn: true, quantity: true },
  credits: { name: 'test.credits', addOn: true, quantity: true },
  euro: { name: 'test.euro', addOn: true },
  annual: { name: 'test.annual', addOn: true },
  bimonth: { name: 'test.bimonth', addOn: true },
  missing: { name: 'test.missing', addOn: true },
};
const product = defineProduct({
  name: 'Items',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['api-keys'],
  extensions: {
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
  },
});

function setPrices(stripe: ReturnType<typeof fakeStripe>) {
  stripe.prices.push(
    price('plus', 900, 'month'),
    price('pro', 2900, 'month'),
    price('seats', 200, 'month'),
    price('storage', 300, 'month'),
    price('credits', 500, null),
    { ...price('euro', 100, 'month'), currency: 'eur' },
    price('annual', 1000, 'year'),
    { ...price('bimonth', 100, 'month'), recurring: { interval: 'month', interval_count: 2 } },
  );
}

export async function itemsApp(stripe: ReturnType<typeof fakeStripe>): Promise<TestApp> {
  setPrices(stripe);
  const t = await createProductTestApp(
    {
      product,
      modules: [
        ...buffcoreModules(product, {
          identity: {
            accountRoles: { payer: ['payments.change_items'], viewer: ['payments.get_billing'] },
          },
        }),
        payments,
      ],
      settings: { payments: { plans } },
      catalogs: [
        { en: Object.fromEntries(Object.keys(plans).map((key) => [`test.${key}`, key])), es: {} },
      ],
    },
    { http: stripe.http },
  );
  await addMembers(t);
  return t;
}

async function addMembers(t: TestApp) {
  await t.app.orm.em
    .fork()
    .execute('insert into accounts (id, display_id, kind, created_at) values (?, ?, ?, now())', [
      otherAccount,
      'A-OTHER',
      'default',
    ]);
  for (const [person, role, account] of [
    [payer, 'payer', accountId],
    [viewer, 'viewer', accountId],
    [outsider, 'owner', otherAccount],
  ] as const) {
    await t.app.orm.em
      .fork()
      .execute(
        'insert into account_members (id, account_id, user_id, role, created_at) values (?, ?, ?, ?, now())',
        [uuidv7(), account, person.id, role],
      );
  }
}

export async function resetItems(t: TestApp, stripe: ReturnType<typeof fakeStripe>) {
  const em = t.app.orm.em.fork();
  await em.nativeDelete(CustomerEntity, {});
  await em.execute('delete from payments_events');
  await em.execute("delete from events where name like 'payments.%'");
  em.create(CustomerEntity, {
    accountId,
    customerId: 'cus_1',
    subscriptionId: 'sub_1',
    plan: 'plus',
    status: 'active',
  });
  await em.flush();
  stripe.subscriptions.clear();
  stripe.subscriptions.set('sub_1', {
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    items: {
      data: [
        {
          id: 'si_original',
          price: stripe.prices[0],
          quantity: 1,
          current_period_end: 1_798_761_600,
        },
      ],
    },
  });
  stripe.calls.length = 0;
  stripe.events.length = 0;
  stripe.checkouts.clear();
}

export const requestItems = (
  t: TestApp,
  items: SubscriptionItem[],
  change = true,
  actor: Actor = accountOwner,
  locale = 'en',
) =>
  t.server.inject({
    method: change ? 'PUT' : 'POST',
    url: `/v1/ext/payments/accounts/${accountId}/${change ? 'items' : 'checkout'}`,
    headers: { ...actAs(actor), 'accept-language': locale },
    payload: { items },
  });

export async function synced(t: TestApp, stripe: ReturnType<typeof fakeStripe>) {
  stripe.emit('customer.subscription.updated', { id: 'sub_1' });
  const res = await t.server.inject({ method: 'POST', url: '/v1/ext/payments/events' });
  if (res.statusCode !== 200) throw new Error(res.body);
  await drainJobs(t.app);
}
