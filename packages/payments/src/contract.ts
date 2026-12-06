// The payments extension's routes, shared by its server, its console section and its app screens.
// The app's live under /v1/ext/payments/, the console's under /v1/admin/ext/payments/.
import { cursorQuery, ok, page, route, zId } from '@buffcore/contracts';
import { z } from 'zod';

/** Whether payments work, and against which of Stripe's modes. `refused`: a live key outside production. */
export const PaymentsMode = z.enum(['off', 'test', 'live', 'refused']);
export type PaymentsMode = z.infer<typeof PaymentsMode>;

/** A subscription's state, in three words: paying, a payment failed (Stripe retries), or ended. */
export const SubscriptionStatus = z.enum(['active', 'past_due', 'canceled']);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;

/** A plan's price as Stripe has it: minor units; `interval` null for a one-off payment. */
export const Price = z.object({
  amount: z.number().int(),
  currency: z.string(),
  interval: z.enum(['day', 'week', 'month', 'year']).nullable(),
  /** Every how many intervals (1: each month). */
  every: z.number().int(),
});
export type Price = z.infer<typeof Price>;

/** One of the product's plans, in the reader's language; `price` null while Stripe has none for it. */
export const Plan = z.object({
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  price: Price.nullable(),
});
export type Plan = z.infer<typeof Plan>;

export const SubscriptionItem = z.object({
  plan: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(999),
});
export type SubscriptionItem = z.infer<typeof SubscriptionItem>;

const ReadSubscriptionItem = SubscriptionItem.extend({ quantity: z.number().int().min(0) });

export const Subscription = z.object({
  plan: z.string(),
  items: z.array(ReadSubscriptionItem),
  status: SubscriptionStatus,
  /** When the paid period ends: it renews then, or ends if `ending`. */
  periodEnd: z.iso.datetime().nullable(),
  /** Cancelled in the portal: it stays on until `periodEnd`, then ends. */
  ending: z.boolean(),
});
export type Subscription = z.infer<typeof Subscription>;

/** A payment as the account and the console read it. */
export const Payment = z.object({
  id: zId,
  plan: z.string(),
  amount: z.number().int(),
  currency: z.string(),
  status: z.enum(['paid', 'failed']),
  at: z.iso.datetime(),
});
export type Payment = z.infer<typeof Payment>;

/**
 * A metered price's usage this period: units reported (`pending`: those Stripe hasn't taken yet)
 * and the amount so far in minor units (null while payments are off, or for a tiered price).
 */
export const MeteredUsage = z.object({
  price: z.string(),
  /** The unit it counts, in the reader's language. */
  unit: z.string(),
  quantity: z.number().int(),
  pending: z.number().int(),
  amount: z.number().int().nullable(),
  currency: z.string().nullable(),
});
export type MeteredUsage = z.infer<typeof MeteredUsage>;

/** What an account's billing screen shows, in one call. */
export const Billing = z.object({
  mode: PaymentsMode,
  plans: z.array(Plan),
  subscription: Subscription.nullable(),
  /** The account's latest payment that failed and isn't paid yet. */
  failed: Payment.nullable(),
  /** The one-off plans the account has paid for. */
  paid: z.array(z.string()),
  /** Its plan's metered prices, this period. */
  usage: z.array(MeteredUsage),
});
export type Billing = z.infer<typeof Billing>;

/** A subscription in the console: the account, and the address Stripe has for it. */
export const SubscriptionRow = Subscription.extend({
  id: zId,
  accountId: zId,
  email: z.string().nullable(),
});
export type SubscriptionRow = z.infer<typeof SubscriptionRow>;

export const FailedRow = Payment.extend({ accountId: zId, email: z.string().nullable() });
export type FailedRow = z.infer<typeof FailedRow>;

const onAccount = { type: 'account', param: 'accountId' } as const;
const accountParams = z.object({ accountId: zId });
const stripePage = z.object({ url: z.url() });
const returnTo = z.string().max(512).optional();

export const getBilling = route({
  method: 'GET',
  path: '/v1/ext/payments/accounts/:accountId',
  params: accountParams,
  response: Billing,
  part: onAccount,
  name: 'get_billing',
  description:
    "The account's billing: the product's plans with their prices, its subscription, a payment that failed, the one-off plans it paid for, and its metered usage this period.",
  closedBecause: "A person's billing session or return check",
});

export const startCheckout = route({
  method: 'POST',
  path: '/v1/ext/payments/accounts/:accountId/checkout',
  params: accountParams,
  body: z.union([
    z.strictObject({ plan: z.string().min(1).max(64), returnTo }),
    z.strictObject({ items: z.array(SubscriptionItem.strict()).min(1).max(10), returnTo }),
  ]),
  response: stripePage,
  part: onAccount,
  name: 'start_checkout',
  action: { risk: 'high', alwaysHuman: true },
  // Check the current return-path allowlist on every call and keep hosted session URLs out of Redis.
  noReplay: true,
  description:
    'Start hosted checkout using a configured plan key or items, with an optional allowed app return path. The signed-in account member gets the payment page URL.',
  closedBecause: 'Only a signed-in account member may start checkout',
});

export const openPortal = route({
  method: 'POST',
  path: '/v1/ext/payments/accounts/:accountId/portal',
  params: accountParams,
  response: stripePage,
  part: onAccount,
  name: 'open_portal',
  description:
    "Stripe's customer portal for the account: change plan, update the card, cancel, and every receipt.",
  closedBecause: "A person's billing session or return check",
});

export const changeItems = route({
  method: 'PUT',
  path: '/v1/ext/payments/accounts/:accountId/items',
  params: z.object({ accountId: zId }),
  body: z.strictObject({ items: z.array(SubscriptionItem).min(1).max(10) }),
  response: ok,
  part: onAccount,
  name: 'change_items',
  action: { risk: 'high', alwaysHuman: true },
  description:
    "Change the plans and quantities on this account's subscription; Stripe prorates the change on the next invoice.",
  closedBecause: 'It changes what a person pays',
});

export const checkEvents = route({
  method: 'POST',
  path: '/v1/ext/payments/events',
  access: 'public',
  response: ok,
  // Stripe's deliveries, and the app back from Stripe's pages: the body is never read.
  limit: { tries: 120, seconds: 60 },
  name: 'check_events',
  description:
    "Stripe's webhook: asks the worker to read the new events from Stripe now. The body is never read, so nothing sent here is trusted.",
  closedBecause: "A person's billing session or return check",
});

export const getOverview = route({
  method: 'GET',
  path: '/v1/admin/ext/payments/overview',
  response: z.object({
    mode: PaymentsMode,
    plans: z.array(Plan),
    counts: z.object({
      active: z.number().int(),
      pastDue: z.number().int(),
      canceled: z.number().int(),
      failed: z.number().int(),
    }),
    /** Each metered price across the live subscriptions, each in its own current period. */
    usage: z.array(MeteredUsage),
  }),
  roles: ['owner'],
  name: 'get_overview',
  description:
    "Whether payments work (off, Stripe's test mode, live), the product's plans with Stripe's prices, how many subscriptions are in each state, and metered usage this period.",
  closedBecause: "An operator's console action",
});

export const listSubscriptions = route({
  method: 'GET',
  path: '/v1/admin/ext/payments/subscriptions',
  query: cursorQuery,
  response: page(SubscriptionRow),
  roles: ['owner'],
  name: 'list_subscriptions',
  audit: 'sensitive-read',
  carries: ['contact'],
  description: 'Every subscription with its state, newest first. An audited sensitive read.',
  closedBecause: "An operator's console action",
});

export const listFailedPayments = route({
  method: 'GET',
  path: '/v1/admin/ext/payments/failed',
  query: cursorQuery,
  response: page(FailedRow),
  roles: ['owner'],
  name: 'list_failed_payments',
  audit: 'sensitive-read',
  carries: ['contact'],
  description:
    'Payments that failed and are not paid yet, newest first: Stripe retries them. An audited sensitive read.',
  closedBecause: "An operator's console action",
});
