import { AppError, type Ctx, type EventDef } from '@buffcore/server';
import type { SubscriptionItem } from './contract.ts';
import type { PaymentProvider, ProviderItem } from './provider.ts';
import { meteredKeys, type PaymentsSettings, settingsOfPayments } from './settings.ts';
import type { StoredSubscriptionItems } from './subscription-items.ts';

export const itemError = (key: string, status = 409) =>
  new AppError({
    code:
      status === 404
        ? 'not_found'
        : key === 'noPrice' || key === 'notMetered' || key === 'meterSetup'
          ? 'price_missing'
          : 'conflict',
    status,
    messageKey: `payments.errors.${key}`,
  });

/** Structural rules shared by writes and Status; provider-reported items are never corrected. */
export function itemsProblem(
  items: readonly SubscriptionItem[],
  plans: PaymentsSettings['plans'],
  allowRetired = false,
) {
  const seen = new Set<string>();
  let bases = 0;
  for (const item of items) {
    const configured = Object.hasOwn(plans, item.plan);
    if (!configured && !allowRetired) return 'unknownPlan';
    if (seen.has(item.plan)) return 'duplicatePlan';
    seen.add(item.plan);
    if (!configured) continue;
    const plan = plans[item.plan];
    if (!plan?.addOn && ++bases > 1) return 'basePlans';
    if (item.quantity > 1 && !plan?.quantity) return 'quantity';
  }
  return null;
}

export function checkItems(items: readonly SubscriptionItem[], plans: PaymentsSettings['plans']) {
  const problem = itemsProblem(items, plans);
  if (problem) throw itemError(problem, problem === 'unknownPlan' ? 404 : 409);
}

/** The same settings and price rules for checkout and a subscription change. */
export async function resolveItems(
  ctx: Ctx,
  provider: PaymentProvider,
  items: readonly SubscriptionItem[],
): Promise<ProviderItem[]> {
  const { plans } = settingsOfPayments(ctx.app);
  checkItems(items, plans);
  const prices = await provider.prices(
    ctx,
    items.map((item) => item.plan),
  );
  const resolved: ProviderItem[] = items.map((item) => {
    const price = prices.get(item.plan);
    if (!price) throw itemError('noPrice');
    return { ...item, price };
  });
  // The plans' metered prices ride along, each once and with no quantity: usage is reported.
  const metered = meteredKeys(
    plans,
    items.map((item) => item.plan),
  );
  const usage = metered.length ? await provider.prices(ctx, metered) : new Map();
  const meters = new Set<string>();
  for (const key of metered) {
    const price = usage.get(key);
    if (!price) throw itemError('noPrice');
    const meter = price.metered?.meter;
    if (!meter) throw itemError('notMetered');
    // Stripe bills a meter's event to every item on it: one report would be billed twice.
    if (meters.has(meter)) throw itemError('sharedMeter');
    meters.add(meter);
    // Payments shows quantity × rate: only a summing meter and an untransformed price bill that.
    const found = await provider.meter(ctx, meter);
    if (!found?.active || !found.sums || price.metered.transformed) throw itemError('meterSetup');
    resolved.push({ plan: key, quantity: 1, metered: true, price });
  }
  const first = resolved[0]?.price;
  for (const { price } of resolved) {
    if (resolved.length > 1 && price.interval === null) throw itemError('oneOffItems');
    if (price.currency !== first?.currency) throw itemError('currency');
    if (price.interval !== first?.interval || price.every !== first?.every)
      throw itemError('interval');
  }
  return resolved;
}

export const basePlan = (
  items: readonly SubscriptionItem[],
  plans: PaymentsSettings['plans'],
  previousPlan?: string | null,
) => items.find((item) => !plans[item.plan]?.addOn)?.plan ?? previousPlan ?? items[0]?.plan ?? null;

/** Old rows have no items until Stripe next reports the subscription. */
export const subscriptionItems = (row: StoredSubscriptionItems): SubscriptionItem[] =>
  row.items?.length
    ? row.items.flatMap(({ plan, quantity, metered }) =>
        plan && !metered ? [{ plan, quantity }] : [],
      )
    : row.plan
      ? [{ plan: row.plan, quantity: 1 }]
      : [];

export const itemEvent = (plans: readonly string[]): EventDef => ({
  subject: 'payments_customer',
  props: { plan: plans, from: 'number', to: 'number' },
});

export function itemDifferences(
  before: readonly SubscriptionItem[],
  after: readonly SubscriptionItem[],
) {
  const from = new Map(before.map((item) => [item.plan, item.quantity]));
  const to = new Map(after.map((item) => [item.plan, item.quantity]));
  return [...new Set([...from.keys(), ...to.keys()])].flatMap((plan) => {
    const old = from.get(plan) ?? 0;
    const next = to.get(plan) ?? 0;
    return old === next ? [] : [{ plan, from: old, to: next }];
  });
}
