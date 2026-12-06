import type { SubscriptionStatus } from './contract.ts';
import type {
  CheckoutDone,
  PaymentProvider,
  ProviderEvent,
  ProviderPrice,
  ProviderSubscription,
} from './provider.ts';
import { type List, type StripeObject, stripeApi } from './stripe-api.ts';
import { itemsOfSubscription, updateSubscriptionItems } from './stripe-items.ts';
import { dateOf, invoiceLines, invoiceRefund } from './stripe-lines.ts';
import { portalConfiguration } from './stripe-portal.ts';
import { meteredOf, meterOf, sendMeterEvent } from './stripe-usage.ts';

export { formOf, STRIPE_VERSION } from './stripe-api.ts';

/** Stripe, the one payment provider (`provider.ts`), by its REST API (`stripe-api.ts`). */

/** The events payments read, and what each is about. */
const KINDS: Readonly<Record<string, 'checkout' | 'subscription' | 'invoice' | 'refund'>> = {
  'checkout.session.completed': 'checkout',
  // A one-off paid by a method that settles later (a bank debit) is paid only then.
  'checkout.session.async_payment_succeeded': 'checkout',
  'customer.subscription.created': 'subscription',
  'customer.subscription.updated': 'subscription',
  'customer.subscription.deleted': 'subscription',
  'invoice.payment_failed': 'invoice',
  'invoice.paid': 'invoice',
  'invoice.voided': 'invoice',
  'charge.refunded': 'refund',
  'charge.refund.updated': 'refund',
  'charge.dispute.closed': 'refund',
};

/** Stripe's subscription states in payments' three; one Stripe adds later reads as needing payment. */
const STATUS: Readonly<Record<string, SubscriptionStatus>> = {
  active: 'active',
  trialing: 'active',
  canceled: 'canceled',
  incomplete_expired: 'canceled',
};

/** With no cursor yet, events as far back as this (Stripe keeps 30 days). */
const FIRST_LOOK_S = 3 * 24 * 60 * 60;

interface StripeEvent {
  id: string;
  type: string;
  data: { object: StripeObject };
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : null);
const idOf = (value: unknown) => text(value) ?? text((value as { id?: unknown } | null)?.id);

function checkoutDone(session: StripeObject): CheckoutDone {
  const metadata = (session.metadata ?? {}) as StripeObject;
  const details = (session.customer_details ?? {}) as StripeObject;
  return {
    id: String(session.id),
    customerId: idOf(session.customer),
    email: text(details.email),
    plan: text(metadata.plan),
    subscriptionId: idOf(session.subscription),
    invoiceId: idOf(session.invoice),
    paid: session.payment_status === 'paid',
    amount: Number(session.amount_total ?? 0),
    currency: String(session.currency ?? ''),
  };
}

function eventOf({ id, type, data }: StripeEvent): ProviderEvent | null {
  const kind = KINDS[type];
  if (kind === 'checkout') return { id, kind, checkout: checkoutDone(data.object) };
  const objectId =
    kind === 'refund' && type !== 'charge.refunded'
      ? idOf(data.object.charge)
      : text(data.object.id);
  return kind && objectId ? { id, kind, objectId } : null;
}

export function stripe(key: string): PaymentProvider {
  const api = stripeApi(key);
  return {
    async prices(ctx, keys) {
      const found = new Map<string, ProviderPrice>();
      if (!keys.length) return found;
      const list = await api.get<List<StripeObject>>(ctx, '/prices', {
        active: 'true',
        limit: '10',
        'lookup_keys[]': keys,
      });
      for (const price of list.data) {
        const lookup = text(price.lookup_key);
        const recurring = price.recurring as StripeObject | null;
        const metered = recurring?.usage_type === 'metered' ? meteredOf(price) : undefined;
        // A price without one amount (tiered) isn't a plan payments can show; a metered one is usage.
        if (price.active === false || !lookup) continue;
        if (typeof price.unit_amount !== 'number' && !metered) continue;
        found.set(lookup, {
          id: String(price.id),
          product: String(idOf(price.product)),
          amount: typeof price.unit_amount === 'number' ? price.unit_amount : 0,
          currency: String(price.currency),
          interval: (recurring?.interval as ProviderPrice['interval']) ?? null,
          every: Number(recurring?.interval_count ?? 1),
          ...(metered ? { metered } : {}),
        });
      }
      return found;
    },

    async customer(ctx, accountId) {
      const params = {
        'metadata[account_id]': accountId,
        'metadata[product]': ctx.app.product.name,
      };
      // Two first payments at once get one customer: Stripe answers a repeated key with the first.
      const made = await api.post<{ id: string }>(
        ctx,
        '/customers',
        params,
        `customer-${accountId}`,
      );
      return made.id;
    },

    async checkout(ctx, { items, plan, customerId, successUrl, cancelUrl }) {
      const recurring = items[0]?.price.interval !== null;
      const lines: Record<string, string> = {};
      items.forEach((item, i) => {
        lines[`line_items[${i}][price]`] = item.price.id;
        // A metered price takes no quantity: its usage is reported to its meter.
        if (!item.metered) lines[`line_items[${i}][quantity]`] = String(item.quantity);
      });
      const session = await api.post<{ url: string }>(ctx, '/checkout/sessions', {
        mode: recurring ? 'subscription' : 'payment',
        ...lines,
        customer: customerId,
        // A one-off payment gets an invoice too: its receipt, in the portal.
        'invoice_creation[enabled]': recurring ? null : 'true',
        'metadata[plan]': plan,
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      return session.url;
    },

    updateItems: (ctx, id, items, previous) =>
      updateSubscriptionItems(ctx, api, id, items, previous),

    async portal(ctx, { customerId, returnUrl, plans }) {
      const session = await api.post<{ url: string }>(ctx, '/billing_portal/sessions', {
        customer: customerId,
        return_url: returnUrl,
        configuration: await portalConfiguration(ctx, api, plans),
      });
      return session.url;
    },

    async events(ctx, after) {
      const base = { limit: '100', 'types[]': Object.keys(KINDS) };
      const found: StripeEvent[] = [];
      if (after) {
        // Stripe lists newest first; `ending_before` pages toward the newest.
        for (let before = after; ; ) {
          const page = await api.get<List<StripeEvent>>(ctx, '/events', {
            ...base,
            ending_before: before,
          });
          found.push(...page.data.toReversed());
          const newest = page.data[0];
          if (!page.has_more || !newest) break;
          before = newest.id;
        }
      } else {
        const since = String(Math.floor(Date.now() / 1000) - FIRST_LOOK_S);
        for (let starting: string | null = null; ; ) {
          const page: List<StripeEvent> = await api.get(ctx, '/events', {
            ...base,
            'created[gte]': since,
            starting_after: starting,
          });
          found.unshift(...page.data.toReversed());
          const oldest = page.data.at(-1);
          if (!page.has_more || !oldest) break;
          starting = oldest.id;
        }
      }
      return found.flatMap((event) => eventOf(event) ?? []);
    },

    async subscription(ctx, id) {
      const path = `/subscriptions/${encodeURIComponent(id)}`;
      const sub = await api.find(ctx, path, { 'expand[]': ['customer'] });
      if (!sub) return null;
      const item = (sub.items as List<StripeObject> | undefined)?.data[0];
      const end = item?.current_period_end;
      const start = item?.current_period_start;
      return {
        id: String(sub.id),
        customerId: String(idOf(sub.customer)),
        email: text((sub.customer as StripeObject | null)?.email),
        status: STATUS[String(sub.status)] ?? 'past_due',
        items: itemsOfSubscription(sub),
        periodStart: typeof start === 'number' ? new Date(start * 1000) : null,
        periodEnd: typeof end === 'number' ? new Date(end * 1000) : null,
        ending: sub.cancel_at_period_end === true || typeof sub.cancel_at === 'number',
      } satisfies ProviderSubscription;
    },

    async invoice(ctx, id) {
      const invoice = await api.find(ctx, `/invoices/${encodeURIComponent(id)}`);
      if (!invoice) return null;
      const settled = invoice.status === 'paid' || invoice.status === 'void';
      return {
        id: String(invoice.id),
        customerId: String(idOf(invoice.customer)),
        settled,
        failed: !settled && Number(invoice.attempt_count ?? 0) > 0,
        amount: Number(invoice.amount_due ?? 0),
        amountPaid: Number(invoice.amount_paid ?? 0),
        tax: ((invoice.total_taxes ?? []) as { amount: number }[]).reduce(
          (sum, tax) => sum + tax.amount,
          0,
        ),
        currency: String(invoice.currency ?? ''),
        paidAt:
          invoice.status === 'paid'
            ? (dateOf((invoice.status_transitions as StripeObject | null)?.paid_at) ?? new Date())
            : null,
        lines: invoice.status === 'paid' ? await invoiceLines(ctx, api, id) : [],
      };
    },

    refund: (ctx, id) => invoiceRefund(ctx, api, id),

    sendUsage: (ctx, input) => sendMeterEvent(ctx, api, input),

    meter: (ctx, id) => meterOf(ctx, api, id),

    async deleteCustomer(ctx, id) {
      const path = `/customers/${encodeURIComponent(id)}`;
      await api.call(ctx, 'DELETE', path, {}, { missingIsFine: true });
    },
  };
}
