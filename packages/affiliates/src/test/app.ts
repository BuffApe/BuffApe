import { defineProduct } from '@buffcore/config';
import { uuidv7 } from '@buffcore/db';
import { buffcoreModules } from '@buffcore/modules';
import { aiModule } from '@buffcore/modules/ai';
import { automationModule } from '@buffcore/modules/automation';
import { emit } from '@buffcore/modules/events';
import {
  actAs,
  createProductTestApp,
  MINIMAL,
  owner,
  type TestApp,
} from '@buffcore/modules/testing';
import payments from '@buffcore/payments';
import { BUFFCORE_VERSION, type Ctx } from '@buffcore/server';
import affiliates, { affiliateRedirects } from '../server.ts';

export { actAs, MINIMAL, owner };
export const base = '/v1/admin/ext/affiliates';
export const product = defineProduct({
  name: 'test',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en', 'es'],
  features: ['api-keys'],
  signIn: { leakedPasswords: 'off' },
  extensions: {
    payments: { package: '@buffcore/payments', reads: ['contact'], hosts: ['api.stripe.com'] },
    affiliates: { package: '@buffcore/affiliates', reads: ['contact'], hosts: [] },
  },
  connect: { allowOut: ['contact'] },
});
export const create = (silent = true) =>
  createProductTestApp({
    product,
    modules: [
      ...buffcoreModules(product),
      aiModule({ classes: { internal: { providers: ['anthropic'] } }, profiles: {} }),
      automationModule({
        classes: { 'ops.weekly_summary': 'internal', 'support.draft_reply': 'internal' },
      }),
      payments,
      affiliates,
      {
        key: 'testhttp',
        description: 'The product HTTP bridge for affiliate browser navigations.',
        plugin: affiliateRedirects,
      },
    ],
    settings: { affiliates: { silent, rates: { plan: 1250, seat: 1000 }, durationMonths: 12 } },
  });
export const post = (t: TestApp, path: string, body?: object, as = owner) =>
  t.server.inject({
    method: 'POST',
    url: `${base}${path}`,
    payload: body,
    headers: actAs(as),
  });
export async function setup(t: TestApp) {
  await post(t, '/terms/publish');
  const made = await post(t, '/affiliates', { email: 'seller@example.test' });
  if (made.statusCode !== 200) throw new Error(made.body);
  const id = made.json().id as string;
  const linked = await post(t, `/affiliates/${id}/links`, { placement: 'badge-web' });
  return { id, code: linked.json().code as string };
}
export async function line(
  ctx: Ctx,
  amount: number,
  type = 'plan',
  accountId = MINIMAL.account.id,
  paidAt = new Date(),
) {
  const id = uuidv7();
  await ctx.em.execute(
    `insert into payments_payment_lines
    (id, account_id, invoice_id, provider_line_id, line_type, amount, tax, currency, paid_at)
    values (?, ?, ?, ?, ?, ?, 200, 'usd', ?)`,
    [id, accountId, uuidv7(), uuidv7(), type, amount, paidAt],
  );
  return id;
}
export async function event(
  ctx: Ctx,
  id: string,
  amount: number,
  refund = false,
  lineType = 'plan',
) {
  await emit(ctx, refund ? 'payments.line_refunded' : 'payments.line_paid', {
    subject: { type: 'payments_line', id },
    props: { lineId: id, amount, currency: 'usd', ...(refund ? {} : { lineType }) },
  });
}
