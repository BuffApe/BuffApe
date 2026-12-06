import type { Ctx } from '@buffcore/server';
import type { MeteredUsage, PaymentsMode } from './contract.ts';
import { CustomerEntity } from './entity.ts';
import { subscriptionItems } from './items.ts';
import { providerOf } from './provider.ts';
import { meteredKeys, meteredPrice, settingsOfPayments } from './settings.ts';

interface Sums {
  price: string;
  quantity: number;
  pending: number;
}

/**
 * Each metered price's usage in its account's current period (from Stripe's last report of the
 * subscription, while it is live): reported units, those Stripe hasn't taken yet, and the amount
 * so far at the price's per-unit rate (null while payments are off, or for a tiered price, whose
 * amount only Stripe's invoice knows). One account's, or every account's for the console.
 */
export async function meteredUsage(
  ctx: Ctx,
  mode: PaymentsMode,
  accountId?: string,
): Promise<MeteredUsage[]> {
  const { plans } = settingsOfPayments(ctx.app);
  let keys = meteredKeys(plans);
  if (!keys.length) return [];
  if (accountId) {
    const row = await ctx.em.findOne(CustomerEntity, { accountId });
    const live = row && (row.status === 'active' || row.status === 'past_due');
    keys = live
      ? meteredKeys(
          plans,
          subscriptionItems(row).map((item) => item.plan),
        )
      : [];
    if (!keys.length) return [];
  }
  const sums = await ctx.em.execute<Sums[]>(
    `select u.price, sum(u.quantity)::bigint::float8 as quantity,
            (sum(u.quantity) filter (where u.state <> 'taken'))::bigint::float8 as pending
       from payments_usage u join payments_customers c on c.account_id = u.account_id
      where c.status in ('active', 'past_due')
        and u.at >= coalesce(c.period_start, '-infinity') and u.at < coalesce(c.period_end, 'infinity')
        ${accountId ? 'and u.account_id = ?' : ''}
      group by u.price`,
    accountId ? [accountId] : [],
  );
  const prices =
    mode === 'test' || mode === 'live' ? await providerOf(ctx).prices(ctx, keys) : new Map();
  return keys.map((key) => {
    const sum = sums.find((row) => row.price === key);
    const quantity = Number(sum?.quantity ?? 0);
    const price = prices.get(key);
    const rate = price?.metered?.unitAmount;
    return {
      price: key,
      unit: ctx.t(meteredPrice(plans, key)?.unit ?? key),
      quantity,
      pending: Number(sum?.pending ?? 0),
      amount: rate ? Math.round(quantity * Number(rate)) : null,
      currency: price?.currency ?? null,
    };
  });
}
