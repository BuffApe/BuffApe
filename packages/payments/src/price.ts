import { formatMoney, type T } from '@buffcore/i18n';
import type { Price } from './contract.ts';

/** A price in the reader's words: "$12.00 a month", "$90.00 every 3 months", or "$25.00" once. */
export function priceText(t: T, locale: string, price: Price): string {
  const amount = formatMoney(locale, price.amount, price.currency);
  return price.interval
    ? t(`payments.price.${price.interval}`, { amount, every: price.every })
    : amount;
}
