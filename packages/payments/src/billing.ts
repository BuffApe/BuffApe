import { type Ctx, runAction } from '@buffcore/server';
import {
  changeItems as changeItemsRoute,
  type Payment,
  type Subscription,
  type SubscriptionItem,
} from './contract.ts';
import { CustomerEntity, PaymentEntity, toPayment, toSubscription } from './entity.ts';

/**
 * For the product's own code: an account's subscription (its plan, and whether it is paid up), to
 * decide what the account may do; null when it has none.
 */
export async function subscriptionOf(
  ctx: Pick<Ctx, 'em'>,
  accountId: string,
): Promise<Subscription | null> {
  const row = await ctx.em.findOne(CustomerEntity, { accountId });
  return row ? toSubscription(row) : null;
}

/** A payment by its ID: what a subscriber to `payments.paid` gives the account for it. */
export async function paymentOf(
  ctx: Pick<Ctx, 'em'>,
  id: string,
): Promise<(Payment & { accountId: string }) | null> {
  const row = await ctx.em.findOne(PaymentEntity, { id });
  return row ? { ...toPayment(row), accountId: row.accountId } : null;
}

/** Change through the same rights and human-only door as HTTP; Stripe's next report writes it. */
export function changeItems(ctx: Ctx, accountId: string, items: SubscriptionItem[]) {
  return runAction(ctx, changeItemsRoute, { params: { accountId }, body: { items } });
}
