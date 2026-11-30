import type { Ctx } from '@buffcore/server';
import type { PaymentsMode, Plan } from './contract.ts';
import { providerOf } from './provider.ts';
import { settingsOfPayments } from './settings.ts';

/**
 * The product's plans, in its order and the reader's language, each with Stripe's price for its
 * lookup key (one call). With payments off or refused, they show without prices.
 */
export async function plansOf(ctx: Ctx, mode: PaymentsMode): Promise<Plan[]> {
  const declared = Object.entries(settingsOfPayments(ctx.app).plans);
  const on = mode === 'test' || mode === 'live';
  const prices = on
    ? await providerOf(ctx).prices(
        ctx,
        declared.map(([key]) => key),
      )
    : new Map();
  return declared.map(([key, plan]) => {
    const price = prices.get(key);
    return {
      key,
      name: ctx.t(plan.name),
      description: plan.description ? ctx.t(plan.description) : null,
      price: price
        ? {
            amount: price.amount,
            currency: price.currency,
            interval: price.interval,
            every: price.every,
          }
        : null,
    };
  });
}
