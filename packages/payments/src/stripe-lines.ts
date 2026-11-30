import type { Ctx } from '@buffcore/server';
import { lineAmount } from './line-amount.ts';
import type { ProviderLine } from './provider.ts';
import type { List, Params, StripeApi, StripeObject } from './stripe-api.ts';

const idOf = (value: unknown): string | null =>
  typeof value === 'string' ? value : ((value as { id?: string } | null)?.id ?? null);
export const dateOf = (value: unknown) =>
  typeof value === 'number' ? new Date(value * 1000) : null;

/** Provider lists are paged even when an invoice has more than its embedded handful of lines. */
async function all(ctx: Ctx, api: StripeApi, path: string, params: Params = {}) {
  const rows: StripeObject[] = [];
  for (let after: string | null = null; ; ) {
    const page: List<StripeObject> = await api.get(ctx, path, {
      ...params,
      limit: '100',
      starting_after: after,
    });
    rows.push(...page.data);
    if (!page.has_more || !page.data.length) return rows;
    after = String(page.data.at(-1)?.id);
  }
}

/** Basil's pricing points at a price ID; its lookup key needs a separate price read. */
export async function invoiceLines(
  ctx: Ctx,
  api: StripeApi,
  invoiceId: string,
): Promise<ProviderLine[]> {
  const lines = await all(ctx, api, `/invoices/${encodeURIComponent(invoiceId)}/lines`);
  const keys = new Map<string, string | null>();
  const result: ProviderLine[] = [];
  for (const line of lines) {
    const pricing = line.pricing as { price_details?: { price?: unknown } } | null;
    const priceId = idOf(pricing?.price_details?.price);
    if (priceId && !keys.has(priceId)) {
      const price = await api.find(ctx, `/prices/${encodeURIComponent(priceId)}`);
      keys.set(priceId, typeof price?.lookup_key === 'string' ? price.lookup_key : null);
    }
    const period = line.period as StripeObject | null;
    result.push({
      id: String(line.id),
      lookupKey: priceId ? (keys.get(priceId) ?? null) : null,
      ...lineAmount(line),
      currency: String(line.currency),
      periodStart: dateOf(period?.start),
      periodEnd: dateOf(period?.end),
    });
  }
  return result;
}

/** Current returned funds, capped at the charge: refunds plus closed, lost disputes. */
async function reversedCharge(ctx: Ctx, api: StripeApi, charge: StripeObject): Promise<number> {
  const disputes = await all(ctx, api, '/disputes', { charge: String(charge.id) });
  const lost = disputes
    .filter((d) => d.status === 'lost')
    .reduce((sum, d) => sum + Number(d.amount), 0);
  return Math.min(Number(charge.amount), Number(charge.amount_refunded ?? 0) + lost);
}

/** Basil removed charge.invoice: Invoice Payments links its PaymentIntent to the invoice. */
export async function invoiceRefund(ctx: Ctx, api: StripeApi, chargeId: string) {
  const charge = await api.find(ctx, `/charges/${encodeURIComponent(chargeId)}`);
  const intent = idOf(charge?.payment_intent);
  if (!intent) return null;
  const links = await all(ctx, api, '/invoice_payments', {
    'payment[type]': 'payment_intent',
    'payment[payment_intent]': intent,
    status: 'paid',
  });
  const invoiceId = idOf(links[0]?.invoice);
  if (!invoiceId) return null;
  const payments = await all(ctx, api, '/invoice_payments', { invoice: invoiceId, status: 'paid' });
  const intents = new Set(payments.map((p) => idOf((p.payment as StripeObject)?.payment_intent)));
  let amount = 0;
  for (const paymentIntent of intents) {
    if (!paymentIntent) continue;
    const charges = await all(ctx, api, '/charges', { payment_intent: paymentIntent });
    for (const charge of charges) amount += await reversedCharge(ctx, api, charge);
  }
  return { invoiceId, amount };
}
