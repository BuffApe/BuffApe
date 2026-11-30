import type { StripeObject } from './stripe-api.ts';

type Amount = { amount: number; type?: string; tax_behavior?: string };
const sum = (amounts: readonly Amount[]) => amounts.reduce((total, one) => total + one.amount, 0);

/** Basil's pretax credits include discounts: subtract each discount only once. */
export function lineAmount(line: StripeObject): { amount: number } {
  const discounts = (line.discount_amounts ?? []) as Amount[];
  const credits = (line.pretax_credit_amounts ?? []) as Amount[];
  const taxes = (line.taxes ?? []) as Amount[];
  const discount = sum(discounts.length ? discounts : credits.filter((c) => c.type === 'discount'));
  const credit = sum(credits.filter((c) => c.type !== 'discount'));
  const inclusiveTax = sum(taxes.filter((t) => t.tax_behavior === 'inclusive'));
  return { amount: Number(line.amount) - discount - credit - inclusiveTax };
}
