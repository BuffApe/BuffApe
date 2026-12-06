import type { Ctx } from '@buffcore/server';
import { itemError } from './items.ts';
import type { ProviderItem, ProviderSubscription } from './provider.ts';
import type { List, StripeApi, StripeObject } from './stripe-api.ts';
import {
  hasUnnamedItems,
  nameSubscriptionItems,
  type StoredSubscriptionItems,
} from './subscription-items.ts';

export const itemsOfSubscription = (sub: StripeObject): ProviderSubscription['items'] =>
  ((sub.items as List<StripeObject> | undefined)?.data ?? []).map((item) => {
    const price = item.price as StripeObject;
    const metered = (price.recurring as StripeObject | null)?.usage_type === 'metered';
    return {
      plan: typeof price.lookup_key === 'string' && price.lookup_key ? price.lookup_key : null,
      priceId: String(price.id),
      quantity: Number(item.quantity ?? 1),
      ...(metered ? { metered: true as const } : {}),
    };
  });

/** Item IDs belong to Stripe: read them for this change, use them, and never store them. */
export async function updateSubscriptionItems(
  ctx: Ctx,
  api: StripeApi,
  id: string,
  items: readonly ProviderItem[],
  previous: StoredSubscriptionItems,
): Promise<void> {
  const path = `/subscriptions/${encodeURIComponent(id)}`;
  const sub = await api.get<StripeObject>(ctx, path);
  const named = nameSubscriptionItems(itemsOfSubscription(sub), previous);
  if (hasUnnamedItems(named)) throw itemError('unnamedItems');
  const names = new Map(named.map((item) => [item.priceId, item.plan]));
  const pending = new Map(items.map((item) => [item.plan, item]));
  const params: Record<string, string> = {};
  let index = 0;
  for (const current of (sub.items as List<StripeObject>).data) {
    const key = names.get(String((current.price as StripeObject).id));
    const item = key ? pending.get(key) : undefined;
    params[`items[${index}][id]`] = String(current.id);
    if (item) {
      // A metered item has no quantity: it stays as it is.
      if (!item.metered) params[`items[${index}][quantity]`] = String(item.quantity);
      pending.delete(item.plan);
    } else params[`items[${index}][deleted]`] = 'true';
    index += 1;
  }
  for (const item of pending.values()) {
    params[`items[${index}][price]`] = item.price.id;
    if (!item.metered) params[`items[${index}][quantity]`] = String(item.quantity);
    index += 1;
  }
  await api.post(ctx, path, params);
}
