export interface StoredItem {
  /** Only price IDs persist; Stripe subscription item IDs never do. */
  priceId?: string;
  plan?: string;
  quantity: number;
}
export interface ReportedItem {
  priceId: string;
  plan: string | null;
  quantity: number;
}
export interface StoredSubscriptionItems {
  plan?: string | null;
  items?: readonly StoredItem[];
}

export const hasUnnamedItems = (items: readonly StoredItem[]) => items.some((item) => !item.plan);

/** A price is named only by its lookup key or a name Payments already stored for that price. */
export function nameSubscriptionItems(
  reported: readonly ReportedItem[],
  previous: StoredSubscriptionItems,
): StoredItem[] {
  const stored: readonly StoredItem[] = previous.items?.length
    ? previous.items
    : previous.plan
      ? [{ plan: previous.plan, quantity: 1 }]
      : [];
  const names = new Map<string, string>();
  for (const item of stored) if (item.priceId && item.plan) names.set(item.priceId, item.plan);
  const resolved = reported.map((item) => ({
    ...item,
    plan: item.plan ?? names.get(item.priceId),
  }));
  const legacyPlan =
    previous.plan &&
    stored.some((item) => item.plan === previous.plan && !item.priceId) &&
    resolved.filter((item) => !item.plan).length === 1 &&
    !resolved.some((item) => item.plan === previous.plan)
      ? previous.plan
      : undefined;
  return resolved.map((item) => {
    const plan = item.plan ?? legacyPlan;
    const entry = { priceId: item.priceId, quantity: item.quantity };
    return plan ? { ...entry, plan } : entry;
  });
}
