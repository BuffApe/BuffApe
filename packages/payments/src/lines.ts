import { type EntityManager, uuidv7 } from '@buffcore/db';
import type { Ctx } from '@buffcore/server';
import { collectedLines } from './collected-lines.ts';
import { PaymentLineEntity } from './entity.ts';
import { emitLine } from './line-events.ts';
import type { ProviderInvoice } from './provider.ts';
import { refundSplit } from './refund-split.ts';
import { meteredPrice, settingsOfPayments } from './settings.ts';

/** Server-only account read, including cumulative refunds; no write action is exposed. */
export const paidLinesOf = (em: EntityManager, accountId: string) =>
  em.find(PaymentLineEntity, { accountId }, { orderBy: { providerLineId: 'asc' } });

/** Resolve a line event's local lineId to its account and billing record. */
export const paidLineOf = (em: EntityManager, id: string) => em.findOne(PaymentLineEntity, { id });

/** Called inside the provider event's transaction; the provider line ID survives event replays. */
export async function recordLines(ctx: Ctx, accountId: string, invoice: ProviderInvoice) {
  const { lineTypes: types, plans } = settingsOfPayments(ctx.app);
  // A mapped price's type; then a metered price's (usage); then a plan's.
  const typeOf = (key: string | null) =>
    (key && Object.hasOwn(types, key) && types[key]) ||
    (key && meteredPrice(plans, key)?.lineType) ||
    'plan';
  for (const line of collectedLines(invoice)) {
    const [made] = await ctx.em.execute<{ id: string }[]>(
      `insert into payments_payment_lines
       (id, account_id, invoice_id, provider_line_id, line_type, amount, tax, currency, period_start, period_end, paid_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (provider_line_id) do nothing returning id`,
      [
        uuidv7(),
        accountId,
        invoice.id,
        line.id,
        typeOf(line.lookupKey),
        line.amount,
        line.tax,
        line.currency,
        line.periodStart,
        line.periodEnd,
        invoice.paidAt,
      ],
    );
    if (made)
      await emitLine(
        ctx,
        'payments.line_paid',
        await ctx.em.findOneOrFail(PaymentLineEntity, made.id),
        line.amount,
      );
  }
}

/** Pro rata cumulative refunds, including corrections when the provider's total falls. */
export async function applyRefund(ctx: Ctx, refund: { invoiceId: string; amount: number }) {
  const lines = await ctx.em.find(PaymentLineEntity, {
    invoiceId: refund.invoiceId,
    amount: { $gt: 0 },
  });
  // The same order as recording (code-unit order, not the database's collation), so ties match.
  lines.sort((a, b) =>
    a.providerLineId < b.providerLineId ? -1 : a.providerLineId > b.providerLineId ? 1 : 0,
  );
  const shares = refundSplit(
    refund.amount,
    lines.map((line) => line.amount + line.tax),
  );
  for (const [index, line] of lines.entries()) {
    const [amount = 0, tax = 0] = refundSplit(shares[index] ?? 0, [line.amount, line.tax]);
    const [changed] = await ctx.em.execute<{ delta: number }[]>(
      `with previous as (select id, refunded_amount, refunded_tax from payments_payment_lines where id = ? for update)
       update payments_payment_lines l set refunded_amount = ?, refunded_tax = ?,
         refunded_at = case when ? + ? = 0 then null else now() end
       from previous p where l.id = p.id and (p.refunded_amount != ? or p.refunded_tax != ?)
       returning ? - p.refunded_amount as delta`,
      [line.id, amount, tax, amount, tax, amount, tax, amount],
    );
    if (changed) await emitLine(ctx, 'payments.line_refunded', line, changed.delta);
  }
}
