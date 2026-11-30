import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';
import type { Payment, Subscription, SubscriptionStatus } from './contract.ts';
import { subscriptionItems } from './items.ts';
import type { StoredItem } from './subscription-items.ts';

/**
 * An account as Stripe knows it: its customer, made by its first Checkout, and its one
 * subscription's items (at most one base plan, with optional add-ons). Written only
 * from what Stripe reports.
 */
export const CustomerEntity = defineEntity({
  name: 'PaymentsCustomer',
  tableName: 'payments_customers',
  properties: {
    id: primaryId(),
    accountId: p.uuid().unique(),
    /** Stripe's `cus_…`. */
    customerId: p.text().unique(),
    /** The address the person gave Checkout, as Stripe has it. */
    email: p.text().nullable(),
    subscriptionId: p.text().nullable().unique(),
    /** The plan's key; null with no subscription. */
    plan: p.text().nullable(),
    items: p
      .json<StoredItem[]>()
      .defaultRaw("'[]'")
      .onCreate(() => []),
    status: p.enum(['active', 'past_due', 'canceled']).nullable(),
    periodEnd: p.datetime().nullable(),
    ending: p.boolean().default(false),
  },
});
// An email address is contact data: redacted from logs, and declared in the extension's `reads`.
markSensitive('PaymentsCustomer', { email: 'contact' });

/**
 * A one-off payment, paid; or a subscription's payment that failed, until Stripe's retry or the
 * person's new card pays it (the row goes then: Stripe keeps every invoice). One row per Stripe
 * object (`cs_…` or `in_…`), so a report Stripe makes twice is written once.
 */
export const PaymentEntity = defineEntity({
  name: 'PaymentsPayment',
  tableName: 'payments_payments',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    stripeId: p.text().unique(),
    plan: p.text(),
    amount: p.integer(),
    currency: p.text(),
    status: p.enum(['paid', 'failed']),
    at: p.datetime().onCreate(() => new Date()),
  },
});

/** Paid invoice lines, including Checkout's invoice; only provider reports write them. */
export const PaymentLineEntity = defineEntity({
  name: 'PaymentsLine',
  tableName: 'payments_payment_lines',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    invoiceId: p.text().index(),
    providerLineId: p.text().unique(),
    lineType: p.text(),
    amount: p.integer(),
    tax: p.integer().default(0),
    currency: p.text(),
    periodStart: p.datetime().nullable(),
    periodEnd: p.datetime().nullable(),
    paidAt: p.datetime(),
    refundedAt: p.datetime().nullable(),
    refundedAmount: p.integer().default(0),
    refundedTax: p.integer().default(0),
  },
});

/**
 * The Stripe events applied, by ID: each is applied once, in the transaction of its changes, and
 * the newest is where the next read starts. Kept 29 days: Stripe keeps events 30.
 */
export const EventEntity = defineEntity({
  name: 'PaymentsEvent',
  tableName: 'payments_events',
  properties: {
    /** Stripe's `evt_…`. */
    id: p.text().primary(),
    at: p.datetime(),
  },
});

export const toSubscription = (row: {
  plan?: string | null;
  items?: StoredItem[];
  status?: SubscriptionStatus | null;
  periodEnd?: Date | null;
  ending: boolean;
}): Subscription | null =>
  row.plan && row.status
    ? {
        plan: row.plan,
        items: subscriptionItems(row),
        status: row.status,
        periodEnd: row.periodEnd ? row.periodEnd.toISOString() : null,
        ending: row.ending,
      }
    : null;

export const toPayment = (row: {
  id: string;
  plan: string;
  amount: number;
  currency: string;
  status: 'paid' | 'failed';
  at: Date;
}): Payment => ({
  id: row.id,
  plan: row.plan,
  amount: row.amount,
  currency: row.currency,
  status: row.status,
  at: row.at.toISOString(),
});
