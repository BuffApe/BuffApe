import { AppError, type Ctx } from '@buffcore/server';
import type { PaymentsMode, Price, SubscriptionItem, SubscriptionStatus } from './contract.ts';
import { stripe } from './stripe.ts';
import type { ReportedItem, StoredSubscriptionItems } from './subscription-items.ts';

/**
 * What payments need from a payment provider, and no more (no vendor lock-in): Stripe is the one
 * there is (`stripe.ts`). Card details never reach BuffCore: Checkout and the portal are the
 * provider's own pages, and only their addresses come back.
 */
export interface PaymentProvider {
  /** The active prices with these lookup keys, by key; a key with none is missing. */
  prices(ctx: Ctx, keys: readonly string[]): Promise<Map<string, ProviderPrice>>;
  /** The account's customer, made once: asked twice at once, it answers the same one. */
  customer(ctx: Ctx, accountId: string): Promise<string>;
  /** Checkout's address for the items: a subscription when they recur, else a one-off payment. */
  checkout(ctx: Ctx, input: CheckoutInput): Promise<string>;
  /** Read the provider's item IDs afresh and change the subscription, with its default proration. */
  updateItems(
    ctx: Ctx,
    id: string,
    items: readonly ProviderItem[],
    previous: StoredSubscriptionItems,
  ): Promise<void>;
  /** The customer portal's address, where the customer switches between these recurring prices. */
  portal(ctx: Ctx, input: PortalInput): Promise<string>;
  /** The events after `after` (an event ID; null: the last three days), oldest first. */
  events(ctx: Ctx, after: string | null): Promise<ProviderEvent[]>;
  /** Null when the provider has no such subscription (any more). */
  subscription(ctx: Ctx, id: string): Promise<ProviderSubscription | null>;
  invoice(ctx: Ctx, id: string): Promise<ProviderInvoice | null>;
  /** Current invoice reversal total: refunds plus lost disputes, including failed-refund corrections. */
  refund(ctx: Ctx, chargeId: string): Promise<{ invoiceId: string; amount: number } | null>;
  /** Usage for the customer, to the metered price's meter; sent twice with one `identifier`, it counts once. */
  sendUsage(ctx: Ctx, input: UsageInput): Promise<void>;
  /** A meter: whether it takes usage now, and whether it sums it (null: no such meter). */
  meter(ctx: Ctx, id: string): Promise<{ active: boolean; sums: boolean } | null>;
  /** Deletes the customer, which ends its subscriptions at once; one already gone is fine. */
  deleteCustomer(ctx: Ctx, id: string): Promise<void>;
}

export interface ProviderPrice extends Price {
  id: string;
  /** The provider's product the price belongs to. */
  product: string;
  /** Set only for a price billed by use (`recurring.usage_type: metered`). */
  metered?: {
    /** The meter its usage is reported to; null on a legacy metered price without one. */
    meter: string | null;
    /** Per unit, in minor units as a decimal string; null when the price is tiered. */
    unitAmount: string | null;
    /** The price divides or rounds the quantity (`transform_quantity`) before billing it. */
    transformed: boolean;
  };
}

export interface ProviderItem extends SubscriptionItem {
  price: ProviderPrice;
  /** A metered price's item: it has no quantity, only usage. */
  metered?: true;
}

export interface UsageInput {
  meter: string;
  customerId: string;
  quantity: number;
  at: Date;
  /** Ours, unique per report: the provider counts a report sent again once. */
  identifier: string;
}

export interface CheckoutInput {
  items: readonly ProviderItem[];
  plan: string;
  customerId: string;
  successUrl: string;
  cancelUrl: string;
}

export interface PortalInput {
  customerId: string;
  returnUrl: string;
  /** The product's recurring plans' prices: the plans a customer may switch between. */
  plans: readonly ProviderPrice[];
}

/** A finished Checkout, as the provider reports it. */
export interface CheckoutDone {
  /** The Checkout session's ID: a one-off payment's own. */
  id: string;
  customerId: string | null;
  email: string | null;
  plan: string | null;
  subscriptionId: string | null;
  invoiceId: string | null;
  paid: boolean;
  amount: number;
  currency: string;
}

export type ProviderEvent =
  | { id: string; kind: 'checkout'; checkout: CheckoutDone }
  | { id: string; kind: 'subscription' | 'invoice' | 'refund'; objectId: string };

export interface ProviderSubscription {
  id: string;
  customerId: string;
  /** The address the customer has given the provider. */
  email: string | null;
  status: SubscriptionStatus;
  /** Raw price IDs and lookup keys; names are resolved from the stored price history. */
  items: ReportedItem[];
  periodStart: Date | null;
  periodEnd: Date | null;
  ending: boolean;
}

export interface ProviderInvoice {
  id: string;
  customerId: string;
  /** Paid, or voided: nothing is owed on it. */
  settled: boolean;
  /** Tried and not settled: a failed payment. */
  failed: boolean;
  amount: number;
  /** Money collected, distinct from the invoice's amount due or positive line totals. */
  amountPaid: number;
  /** The invoice's charged tax, including the effect of credit lines. */
  tax: number;
  currency: string;
  paidAt: Date | null;
  lines: ProviderLine[];
}

export interface ProviderLine {
  id: string;
  lookupKey: string | null;
  /** Net of discounts, credits and inclusive tax, in minor units; tax comes from the invoice. */
  amount: number;
  currency: string;
  periodStart: Date | null;
  periodEnd: Date | null;
}

// shortcut: the key is the extension's own variable, read from the process (app.env holds only
// BuffCore's); move it to Admin › Services once services take payment providers.
const secretKey = () => process.env.STRIPE_SECRET_KEY?.trim() ?? '';

/**
 * Off with no key; a test key is test mode, anywhere; any other key is live, and works only in
 * production: development, tests and staging refuse it, so they never charge a real card.
 */
export function paymentsMode(ctx: Pick<Ctx, 'app'>): PaymentsMode {
  const key = secretKey();
  if (!key) return 'off';
  if (/^(sk|rk)_test_/.test(key)) return 'test';
  return ctx.app.env.APE_ENV === 'production' ? 'live' : 'refused';
}

export const paymentsOff = () =>
  new AppError({ code: 'payments_off', status: 503, messageKey: 'payments.errors.off' });

/** The provider, with its key; refused while payments are off or the key is refused. */
export function providerOf(ctx: Pick<Ctx, 'app'>): PaymentProvider {
  const mode = paymentsMode(ctx);
  if (mode !== 'test' && mode !== 'live') throw paymentsOff();
  return stripe(secretKey());
}
