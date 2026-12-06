import type { RouteRequest } from '@buffcore/contracts';
import { uuidv7 } from '@buffcore/db';
import { AppError, type Ctx, enqueue, handle } from '@buffcore/server';
import { changeItems, checkEvents, getBilling, openPortal, startCheckout } from './contract.ts';
import { CustomerEntity, PaymentEntity, toPayment, toSubscription } from './entity.ts';
import { basePlan, checkItems, itemError, resolveItems } from './items.ts';
import { plansOf } from './plans.ts';
import { type PaymentProvider, paymentsMode, providerOf } from './provider.ts';
import { DEFAULT_RETURN_PATH, settingsOfPayments } from './settings.ts';
import { hasUnnamedItems } from './subscription-items.ts';
import { SYNC } from './sync.ts';
import { meteredUsage } from './usage-read.ts';

const error = (code: string, status: number, key: string) =>
  new AppError({ code, status, messageKey: `payments.errors.${key}` });

const checkoutItems = (body: RouteRequest<typeof startCheckout>['body']) =>
  'items' in body ? body.items : [{ plan: body.plan, quantity: 1 }];

/**
 * The account's customer at Stripe, made before its first Checkout, so every Stripe report about
 * it (a subscription, an invoice) names a customer payments knows.
 */
async function customerOf(ctx: Ctx, provider: PaymentProvider, accountId: string) {
  const row = await ctx.em.findOne(CustomerEntity, { accountId });
  if (row) return row;
  const customerId = await provider.customer(ctx, accountId);
  await ctx.em.execute(
    `insert into payments_customers (id, account_id, customer_id) values (?, ?, ?)
     on conflict (account_id) do nothing`,
    [uuidv7(), accountId, customerId],
  );
  return ctx.em.findOneOrFail(CustomerEntity, { accountId });
}

/**
 * The account's routes (its Owner, or a role given the right), and Stripe's webhook.
 */
export const routes = [
  handle(getBilling, async ({ params }, ctx) => {
    const mode = paymentsMode(ctx);
    const { accountId } = params;
    const [plans, row, failed, paid, usage] = await Promise.all([
      plansOf(ctx, mode),
      ctx.em.findOne(CustomerEntity, { accountId }),
      ctx.em.findOne(PaymentEntity, { accountId, status: 'failed' }, { orderBy: { id: 'desc' } }),
      ctx.em.find(PaymentEntity, { accountId, status: 'paid' }, { fields: ['plan'] }),
      meteredUsage(ctx, mode, accountId),
    ]);
    return {
      mode,
      plans,
      subscription: row ? toSubscription(row) : null,
      failed: failed ? toPayment(failed) : null,
      paid: [...new Set(paid.map((p) => p.plan))],
      usage,
    };
  }),

  // A recurring checkout never creates a second subscription for the account.
  handle(
    startCheckout,
    async ({ params: { accountId }, body }, ctx) => {
      const provider = providerOf(ctx);
      const items = await resolveItems(ctx, provider, checkoutItems(body));
      const plans = items.filter((item) => !item.metered);
      const plan = basePlan(plans, settingsOfPayments(ctx.app).plans) as string;
      const row = await customerOf(ctx, provider, accountId);
      if (items[0]?.price.interval && row.status && row.status !== 'canceled')
        throw error('conflict', 409, 'subscribed');
      const back = `${ctx.app.env.APE_APP_URL}${body.returnTo ?? DEFAULT_RETURN_PATH}`;
      const url = await provider.checkout(ctx, {
        items,
        plan,
        customerId: row.customerId,
        successUrl: `${back}?paid=${plan}`,
        cancelUrl: back,
      });
      if (!ctx.approval) {
        await ctx.app.hooks.call('server.audit', ctx, {
          action: 'payments.start_checkout',
          objectType: 'account',
          objectId: accountId,
          result: 'ok',
        });
      }
      return { url };
    },
    {
      check({ body }, ctx) {
        if (ctx.actor?.kind !== 'member') throw new AppError('forbidden');
        const { plans, returnPaths } = settingsOfPayments(ctx.app);
        if (body.returnTo !== undefined && !returnPaths.includes(body.returnTo))
          throw error('validation_failed', 400, 'returnPath');
        checkItems(checkoutItems(body), plans);
      },
    },
  ),

  handle(changeItems, async ({ params, body }, ctx) => {
    const row = await ctx.em.findOne(CustomerEntity, { accountId: params.accountId });
    if (!row?.subscriptionId || !row.status || row.status === 'canceled')
      throw itemError('noSubscription');
    if (hasUnnamedItems(row.items)) throw itemError('unnamedItems');
    const provider = providerOf(ctx);
    const items = await resolveItems(ctx, provider, body.items);
    if (items[0]?.price.interval === null) throw itemError('recurringItems');
    await provider.updateItems(ctx, row.subscriptionId, items, row);
    return { ok: true as const };
  }),

  // The portal lists the product's recurring plans, so a customer switches between them there.
  handle(openPortal, async ({ params }, ctx) => {
    const provider = providerOf(ctx);
    const row = await ctx.em.findOne(CustomerEntity, { accountId: params.accountId });
    if (!row) throw error('not_found', 404, 'noCustomer');
    const { plans } = settingsOfPayments(ctx.app);
    const keys = Object.keys(plans).filter((key) => !plans[key]?.addOn);
    const prices = [...(await provider.prices(ctx, keys)).values()];
    const url = await provider.portal(ctx, {
      customerId: row.customerId,
      returnUrl: `${ctx.app.env.APE_APP_URL}/payments`,
      plans: prices.filter((p) => p.interval !== null),
    });
    return { url };
  }),

  // One read waits at a time, however many deliveries come.
  handle(checkEvents, async (_req, ctx) => {
    await enqueue(ctx, SYNC, {}, { key: 'now' });
    return { ok: true as const };
  }),
];
