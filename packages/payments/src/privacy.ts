import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onExportAccount,
} from '@buffcore/modules/privacy';
import { type Ctx, enqueue } from '@buffcore/server';
import {
  CustomerEntity,
  PaymentEntity,
  PaymentLineEntity,
  toPayment,
  toSubscription,
  UsageEntity,
} from './entity.ts';
import { subscriptionItems } from './items.ts';
import { paidLinesOf } from './lines.ts';
import { DELETE_CUSTOMER } from './sync.ts';

/**
 * Payments' part of privacy. An account's export holds its billing: the address Stripe has, its
 * subscription and its payments. Deleting the account deletes them, and its customer at Stripe
 * (a job, queued in the deletion's transaction), which ends its subscription: nobody is charged
 * for an account that's gone. Stripe keeps its own invoices, as the law asks of the business.
 */
export async function exportPayments(ctx: Ctx, { accountId }: AccountPeople) {
  const row = await ctx.em.findOne(CustomerEntity, { accountId });
  const payments = await ctx.em.find(PaymentEntity, { accountId }, { orderBy: { id: 'asc' } });
  const billing = {
    email: row?.email ?? null,
    subscription: row ? toSubscription(row) : null,
    // Include unnamed quantities in the export without disclosing internal provider IDs.
    items: row?.items.length
      ? row.items.map(({ plan, quantity }) => (plan ? { plan, quantity } : { quantity }))
      : row
        ? subscriptionItems(row)
        : [],
    payments: payments.map(toPayment),
    lines: await paidLinesOf(ctx.em, accountId),
    usage: (await ctx.em.find(UsageEntity, { accountId }, { orderBy: { id: 'asc' } })).map(
      ({ price, quantity, at, key, state, reportedAt, takenAt }) => ({
        price,
        quantity,
        at,
        key,
        state,
        reportedAt,
        takenAt,
      }),
    ),
  };
  return { json: { 'payments/billing.json': billing } };
}

export async function deletePayments(ctx: Ctx, { accountId }: AccountDeletion) {
  const row = await ctx.em.findOne(CustomerEntity, { accountId });
  await ctx.em.nativeDelete(PaymentEntity, { accountId });
  await ctx.em.nativeDelete(PaymentLineEntity, { accountId });
  await ctx.em.nativeDelete(UsageEntity, { accountId });
  if (!row) return {};
  await ctx.em.nativeDelete(CustomerEntity, { id: row.id });
  await enqueue(ctx, DELETE_CUSTOMER, { customerId: row.customerId }, { key: row.customerId });
  return {};
}

export const paymentsPrivacy = [
  onExportAccount.add(exportPayments),
  onDeleteAccount.add(deletePayments),
];
