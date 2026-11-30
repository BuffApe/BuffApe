/**
 * Formats through the platform's `Intl` APIs only, always in the reader's locale.
 * Times are stored in UTC and shown in the reader's time zone.
 */

export function formatNumber(
  locale: string,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

/** Money is stored as integer cents with a currency code. */
export function formatMoney(locale: string, cents: number, currency: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

/** A day with no time ("2026-10-13"): JavaScript reads it as midnight UTC. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day with no time shows as that day wherever the reader is (read and shown in UTC). */
export function formatDate(
  locale: string,
  date: Date | string | number,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const day = typeof date === 'string' && DAY.test(date);
  return new Intl.DateTimeFormat(locale, day ? { timeZone: 'UTC', ...options } : options).format(
    new Date(date),
  );
}

export function formatDateTime(
  locale: string,
  date: Date | string | number,
  timeZone?: string,
): string {
  return formatDate(locale, date, {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(timeZone ? { timeZone } : {}),
  });
}

export function formatList(
  locale: string,
  items: readonly string[],
  type: Intl.ListFormatType = 'conjunction',
): string {
  return new Intl.ListFormat(locale, { style: 'long', type }).format(items);
}

export function formatRelativeTime(
  locale: string,
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
): string {
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(value, unit);
}
