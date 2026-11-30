import type { ProviderInvoice, ProviderLine } from './provider.ts';
import { refundSplit } from './refund-split.ts';

/** A paid line's share of the invoice's collected net, and of the tax actually charged. */
export type CollectedLine = ProviderLine & { tax: number };

/** Credit lines and customer balances reduce the collected pool, never add commission. */
export function collectedLines(invoice: ProviderInvoice): CollectedLine[] {
  const positive = invoice.lines
    .filter((line) => line.amount > 0)
    .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const tax = Math.min(Math.max(0, invoice.tax), Math.max(0, invoice.amountPaid));
  const amounts = refundSplit(
    invoice.amountPaid - tax,
    positive.map((line) => line.amount),
  );
  const paid = positive
    .map((line, index) => ({ line, amount: amounts[index] ?? 0 }))
    .filter(({ amount }) => amount > 0);
  const taxes = refundSplit(
    tax,
    paid.map(({ line }) => line.amount),
  );
  return paid.map(({ line, amount }, index) => ({ ...line, amount, tax: taxes[index] ?? 0 }));
}
