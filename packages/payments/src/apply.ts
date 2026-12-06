import { uuidv7 } from '@buffcore/db';
import { emit } from '@buffcore/modules/events';
import type { Ctx } from '@buffcore/server';
import { CustomerEntity, PaymentEntity } from './entity.ts';
import { basePlan, itemDifferences, subscriptionItems } from './items.ts';
import { applyRefund, recordLines } from './lines.ts';
import type { CheckoutDone, PaymentProvider, ProviderEvent } from './provider.ts';
import { settingsOfPayments } from './settings.ts';
import { hasUnnamedItems, nameSubscriptionItems } from './subscription-items.ts';

/**
 * What one Stripe event changes, inside its transaction (`ctx.em`). A subscription or an invoice is
 * read again from Stripe, so its state is the newest whatever order the events came in. The
 * events go out only when something changed.
 */
export async function applyEvent(ctx: Ctx, provider: PaymentProvider, event: ProviderEvent) {
  if (event.kind === 'checkout') return applyCheckout(ctx, provider, event.checkout);
  if (event.kind === 'subscription') return syncSubscription(ctx, provider, event.objectId);
  if (event.kind === 'refund') {
    const refund = await provider.refund(ctx, event.objectId);
    if (!refund) return;
    await syncInvoice(ctx, provider, refund.invoiceId);
    return applyRefund(ctx, refund);
  }
  return syncInvoice(ctx, provider, event.objectId);
}

/**
 * A finished Checkout for one of the product's customers (each made for its account before its
 * first Checkout): the address it gave, then its subscription or what it paid for once.
 */
async function applyCheckout(ctx: Ctx, provider: PaymentProvider, done: CheckoutDone) {
  const { customerId, plan } = done;
  const row = customerId ? await ctx.em.findOne(CustomerEntity, { customerId }) : null;
  if (!row || !plan || !(plan in settingsOfPayments(ctx.app).plans)) return;
  if (done.email) row.email = done.email;
  await ctx.em.flush();
  if (done.subscriptionId) return syncSubscription(ctx, provider, done.subscriptionId);
  if (!done.paid) return;
  const [made] = await ctx.em.execute<{ id: string }[]>(
    `insert into payments_payments (id, account_id, stripe_id, plan, amount, currency, status, at)
     values (?, ?, ?, ?, ?, ?, 'paid', now()) on conflict (stripe_id) do nothing returning id`,
    [uuidv7(), row.accountId, done.id, plan, done.amount, done.currency],
  );
  if (made) await emit(ctx, 'payments.paid', { subject: { type: 'payment', id: made.id } });
  if (done.invoiceId) await syncInvoice(ctx, provider, done.invoiceId);
}

/** The account's subscription as Stripe has it now: plan, state, period, ending, the address. */
async function syncSubscription(ctx: Ctx, provider: PaymentProvider, id: string) {
  const sub = await provider.subscription(ctx, id);
  const row = sub && (await ctx.em.findOne(CustomerEntity, { customerId: sub.customerId }));
  if (!sub || !row) return;
  // An old subscription ending never touches the account's current one.
  if (row.subscriptionId && row.subscriptionId !== sub.id && sub.status === 'canceled') return;
  const { plans } = settingsOfPayments(ctx.app);
  const items = nameSubscriptionItems(sub.items, row);
  const named = subscriptionItems({ items });
  const unnamed = hasUnnamedItems(items);
  // Only the same subscription keeps its earlier plan through an unnamed price; a new one earns none.
  const kept = unnamed && row.subscriptionId === sub.id ? row.plan : null;
  const plan = basePlan(named, plans, kept);
  // An unnamed price may be an earlier named item; do not infer its removal.
  const differences = itemDifferences(subscriptionItems(row), named).filter(
    (difference) => !unnamed || difference.to !== 0,
  );
  const changed = row.status !== sub.status || row.plan !== plan;
  Object.assign(row, {
    subscriptionId: sub.id,
    plan,
    items,
    status: sub.status,
    periodStart: sub.periodStart,
    periodEnd: sub.periodEnd,
    ending: sub.ending,
    email: sub.email ?? row.email ?? null,
  });
  await ctx.em.flush();
  for (const props of differences) {
    if (Object.hasOwn(plans, props.plan))
      await emit(ctx, 'payments.item_changed', {
        subject: { type: 'payments_customer', id: row.id },
        props,
      });
  }
  if (changed)
    await emit(ctx, 'payments.subscription_changed', {
      subject: { type: 'payments_customer', id: row.id },
      props: { status: sub.status },
    });
}

/** A subscription's invoice: a failed try is a failed payment, until it is paid or voided (Stripe keeps it). */
async function syncInvoice(ctx: Ctx, provider: PaymentProvider, id: string) {
  const invoice = await provider.invoice(ctx, id);
  if (!invoice) return;
  if (invoice.settled) {
    await ctx.em.nativeDelete(PaymentEntity, { stripeId: invoice.id, status: 'failed' });
    const row =
      invoice.paidAt && (await ctx.em.findOne(CustomerEntity, { customerId: invoice.customerId }));
    if (row) await recordLines(ctx, row.accountId, invoice);
    return;
  }
  const row = await ctx.em.findOne(CustomerEntity, { customerId: invoice.customerId });
  if (!invoice.failed || !row?.plan) return;
  const [made] = await ctx.em.execute<{ id: string }[]>(
    `insert into payments_payments (id, account_id, stripe_id, plan, amount, currency, status, at)
     values (?, ?, ?, ?, ?, ?, 'failed', now()) on conflict (stripe_id) do nothing returning id`,
    [uuidv7(), row.accountId, invoice.id, row.plan, invoice.amount, invoice.currency],
  );
  if (made)
    await emit(ctx, 'payments.payment_failed', { subject: { type: 'payment', id: made.id } });
}
