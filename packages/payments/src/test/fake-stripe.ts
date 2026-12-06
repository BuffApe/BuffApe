// Stripe's API as the tests need it, in memory: prices, Checkout and portal sessions, the events
// list (newest first, paged as Stripe pages it), subscriptions, invoices and deleting a customer.
// It records every call and answers only a call that carries the key and the pinned version.
import type { HttpClient, HttpRequest } from '@buffcore/server';
import { checkoutItems, updateItems } from './stripe-items.ts';

type Json = Record<string, unknown>;
export interface FakeEvent {
  id: string;
  type: string;
  created: number;
  data: { object: Json };
}

export const TEST_KEY = 'sk_test_made_up_for_tests';

export function fakeStripe() {
  const calls: HttpRequest[] = [];
  const prices: Json[] = [];
  const subscriptions = new Map<string, Json>();
  const checkouts = new Map<string, Json>();
  const invoices = new Map<string, Json>();
  const charges = new Map<string, Json>();
  const disputes = new Map<string, Json>();
  const invoicePayments: Json[] = [];
  const meters = new Map<string, Json>();
  /** Meter events Stripe took, one per idempotency key, as Stripe replays a repeated key. */
  const meterEvents = new Map<string, Record<string, string>>();
  // Small pages exercise all provider pagination in the line and refund tests.
  const page = (rows: Json[], url: URL) => {
    const after = url.searchParams.get('starting_after');
    const from = after ? rows.findIndex((row) => row.id === after) + 1 : 0;
    return { data: rows.slice(from, from + 2), has_more: rows.length > from + 2 };
  };
  /** Oldest first. */
  const events: FakeEvent[] = [];
  const deleted: string[] = [];
  const customers = new Map<string, { id: string; email: string | null }>();
  const byKey = new Map<string, string>();
  /** The portal configurations made, oldest first. */
  const configurations: Json[] = [];
  /** Answer the next call with this status, as Stripe refusing it. */
  let refuseNext: number | null = null;
  /** Only a call to this path is refused, when set. */
  let refusePath: string | null = null;
  let n = 0;

  const reply = (status: number, body: unknown) => {
    const text = JSON.stringify(body);
    return { status, headers: new Headers(), text, json: <T>() => JSON.parse(text) as T };
  };

  /** A page of the events as Stripe lists them: newest first, `limit` at a time. */
  function listEvents(url: URL) {
    const types = url.searchParams.getAll('types[]');
    const limit = Number(url.searchParams.get('limit') ?? 10);
    const all = events.filter((e) => types.includes(e.type));
    const before = url.searchParams.get('ending_before');
    if (before) {
      const newer = all.slice(all.findIndex((e) => e.id === before) + 1);
      return { data: newer.slice(0, limit).toReversed(), has_more: newer.length > limit };
    }
    const since = Number(url.searchParams.get('created[gte]') ?? 0);
    const newestFirst = all.filter((e) => e.created >= since).toReversed();
    const after = url.searchParams.get('starting_after');
    const from = after ? newestFirst.findIndex((e) => e.id === after) + 1 : 0;
    const rest = newestFirst.slice(from);
    return { data: rest.slice(0, limit), has_more: rest.length > limit };
  }

  const http: HttpClient = {
    async request(req) {
      calls.push(req);
      const url = new URL(req.url);
      const method = req.method ?? 'GET';
      const form = new URLSearchParams(typeof req.body === 'string' ? req.body : '');
      const signed =
        req.headers?.authorization === `Bearer ${TEST_KEY}` &&
        req.headers['stripe-version'] === '2025-03-31.basil';
      if (!signed) return reply(401, { error: { type: 'invalid_request_error' } });
      if (refuseNext && (!refusePath || url.pathname === refusePath)) {
        const status = refuseNext;
        refuseNext = null;
        refusePath = null;
        return reply(status, { error: { type: 'api_error', code: 'made_up' } });
      }
      const path = url.pathname;
      if (method === 'GET' && path === '/v1/disputes') {
        return reply(
          200,
          page(
            [...disputes.values()].filter((d) => d.charge === url.searchParams.get('charge')),
            url,
          ),
        );
      }
      if (method === 'GET' && path.startsWith('/v1/prices/')) {
        const found = prices.find((p) => p.id === path.slice('/v1/prices/'.length));
        return reply(found ? 200 : 404, found ?? {});
      }
      const invoiceLines = /^\/v1\/invoices\/([^/]+)\/lines$/.exec(path);
      if (method === 'GET' && invoiceLines) {
        const invoice = invoices.get(invoiceLines[1] ?? '');
        return reply(200, page((invoice?.lines as { data: Json[] } | undefined)?.data ?? [], url));
      }
      if (method === 'GET' && path === '/v1/invoice_payments') {
        const invoice = url.searchParams.get('invoice');
        const intent = url.searchParams.get('payment[payment_intent]');
        return reply(
          200,
          page(
            invoicePayments.filter(
              (p) =>
                p.status === 'paid' &&
                (!invoice || p.invoice === invoice) &&
                (!intent || (p.payment as Json).payment_intent === intent),
            ),
            url,
          ),
        );
      }
      if (method === 'GET' && path === '/v1/charges') {
        return reply(
          200,
          page(
            [...charges.values()].filter(
              (c) => c.payment_intent === url.searchParams.get('payment_intent'),
            ),
            url,
          ),
        );
      }
      if (method === 'GET' && path.startsWith('/v1/charges/')) {
        const found = charges.get(path.slice('/v1/charges/'.length));
        return reply(found ? 200 : 404, found ?? {});
      }
      if (method === 'GET' && path === '/v1/prices') {
        const keys = url.searchParams.getAll('lookup_keys[]');
        return reply(200, { data: prices.filter((p) => keys.includes(String(p.lookup_key))) });
      }
      if (method === 'POST' && path === '/v1/checkout/sessions') {
        n += 1;
        const session = {
          id: `cs_${n}`,
          url: `https://checkout.stripe.com/c/pay/cs_${n}`,
          customer: form.get('customer'),
          items: { data: checkoutItems(form, prices) },
        };
        checkouts.set(session.id, session);
        return reply(200, session);
      }
      if (method === 'POST' && path === '/v1/customers') {
        // A repeated idempotency key answers the first customer, as Stripe does.
        const key = req.headers?.['idempotency-key'] ?? `none-${customers.size}`;
        const id = byKey.get(key) ?? `cus_${customers.size + 1}`;
        byKey.set(key, id);
        if (!customers.has(id)) customers.set(id, { id, email: null });
        return reply(200, customers.get(id));
      }
      if (path === '/v1/billing_portal/configurations') {
        if (method === 'GET')
          return reply(200, { data: configurations.toReversed(), has_more: false });
        const made = {
          id: `bpc_${configurations.length + 1}`,
          metadata: { buffcore_payments_plans: form.get('metadata[buffcore_payments_plans]') },
          sent: form.toString(),
        };
        configurations.push(made);
        return reply(200, made);
      }
      if (method === 'POST' && path === '/v1/billing_portal/sessions')
        return reply(200, {
          url: `https://billing.stripe.com/p/session/${form.get('customer')}/${form.get('configuration')}`,
        });
      if (method === 'GET' && path === '/v1/events') return reply(200, listEvents(url));
      if (method === 'GET' && path.startsWith('/v1/billing/meters/')) {
        const found = meters.get(path.slice('/v1/billing/meters/'.length));
        return reply(found ? 200 : 404, found ?? {});
      }
      if (method === 'POST' && path === '/v1/billing/meter_events') {
        const key = req.headers?.['idempotency-key'] ?? `none-${meterEvents.size}`;
        if (!meterEvents.has(key)) meterEvents.set(key, Object.fromEntries(form));
        return reply(200, { object: 'billing.meter_event', ...meterEvents.get(key) });
      }
      const [, kind, id = ''] = /^\/v1\/(subscriptions|invoices|customers)\/(.+)$/.exec(path) ?? [];
      const found = kind === 'subscriptions' ? subscriptions.get(id) : invoices.get(id);
      if (method === 'POST' && kind === 'subscriptions' && found)
        return reply(200, updateItems(found, form, prices));
      if (method === 'GET' && kind === 'subscriptions' && found) {
        const expanded = url.searchParams.getAll('expand[]').includes('customer');
        const customer = customers.get(String(found.customer)) ?? found.customer;
        return reply(200, expanded ? { ...found, customer } : found);
      }
      if (method === 'GET' && kind === 'invoices' && found) return reply(200, found);
      if (method === 'DELETE' && kind === 'customers' && !deleted.includes(id)) {
        deleted.push(id);
        return reply(200, { id, deleted: true });
      }
      return reply(404, { error: { type: 'invalid_request_error', code: 'resource_missing' } });
    },
  };

  return {
    http,
    calls,
    prices,
    subscriptions,
    checkouts,
    invoices,
    charges,
    disputes,
    invoicePayments,
    meters,
    meterEvents,
    events,
    deleted,
    customers,
    configurations,
    /** Refuse the next call, or the next call to `path`. */
    refuse(status: number, path?: string) {
      refuseNext = status;
      refusePath = path ?? null;
    },
    /** Stripe records an event about this object, now. */
    emit(type: string, object: Json, at = Math.floor(Date.now() / 1000)) {
      n += 1;
      events.push({ id: `evt_${n}`, type, created: at, data: { object } });
    },
    /** The form a POST to this path sent last. */
    sent(path: string) {
      const call = calls.findLast((c) => c.method === 'POST' && c.url.endsWith(path));
      return new URLSearchParams(typeof call?.body === 'string' ? call.body : '');
    },
  };
}

/** A Stripe price, recurring each `interval` or once. */
export const price = (lookup: string, amount: number, interval: string | null) => ({
  id: `price_${lookup}`,
  product: `prod_${lookup}`,
  lookup_key: lookup,
  unit_amount: amount,
  currency: 'usd',
  type: interval ? 'recurring' : 'one_time',
  recurring: interval ? { interval, interval_count: 1 } : null,
});

/** A metered Stripe price on a meter, at `decimal` minor units per unit. */
export const meteredPrice = (lookup: string, meter: string, decimal: string) => ({
  ...price(lookup, 0, 'month'),
  unit_amount: null,
  unit_amount_decimal: decimal,
  billing_scheme: 'per_unit',
  recurring: { interval: 'month', interval_count: 1, usage_type: 'metered', meter },
});
