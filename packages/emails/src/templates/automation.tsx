// The API runs through tsx, which applies a tsconfig only to the product's own files, so
// this file names its JSX runtime itself.
/** @jsxRuntime automatic */
/** @jsxImportSource react */
// Automation emails: the weekly summary (v0.6).
import { formatDate, formatNumber, type T } from '@buffcore/i18n';
import { Text } from '@react-email/components';
import { defineEmail, textStyle } from '../email.tsx';

/** A week's numbers (`WeekNumbers` in `@buffcore/contracts/automation`): counts, never a person. */
export interface SummaryNumbers {
  activeUsers: number | null;
  sessions: number | null;
  reports: number;
  flags: number;
  highFlags: number;
  waiting: number;
  aiCostMicro: number;
  newErrors: number;
  backups: { ok: number; failed: number };
  drafts: { approved: number; edited: number; rejected: number };
}

export interface WeeklySummaryProps {
  /** The week's first and last days, `YYYY-MM-DD` (UTC). */
  from: string;
  to: string;
  numbers: SummaryNumbers;
  /** The page's paragraphs by language; a reader whose language has none gets the numbers alone. */
  pages: Readonly<Record<string, readonly string[]>>;
  /** The console's Overview. */
  link: string;
}

const day = (locale: string, date: string) =>
  formatDate(locale, `${date}T00:00:00Z`, { dateStyle: 'medium', timeZone: 'UTC' });

const usd = (locale: string, micro: number) =>
  formatNumber(locale, micro / 1_000_000, {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/** The numbers, one line each; a count the product doesn't keep (null) is left out. */
function lines(n: SummaryNumbers, t: T, locale: string): string[] {
  return [
    ...(n.activeUsers === null
      ? []
      : [t('emails.weeklySummary.activeUsers', { count: n.activeUsers })]),
    ...(n.sessions === null ? [] : [t('emails.weeklySummary.sessions', { count: n.sessions })]),
    t('emails.weeklySummary.reports', { count: n.reports }),
    t('emails.weeklySummary.flags', { count: n.flags, high: n.highFlags }),
    t('emails.weeklySummary.waiting', { count: n.waiting }),
    t('emails.weeklySummary.aiCost', { amount: usd(locale, n.aiCostMicro) }),
    t('emails.weeklySummary.newErrors', { count: n.newErrors }),
    t('emails.weeklySummary.backups', n.backups),
    t('emails.weeklySummary.drafts', n.drafts),
  ];
}

/**
 * The weekly summary, to each Owner in their language: the page AI wrote for that language from
 * the week's numbers, then the numbers. With no page (AI off, or it failed), the numbers alone.
 */
export const weeklySummary = defineEmail<WeeklySummaryProps>({
  key: 'emails.weeklySummary',
  subject: ({ from, to }, { t, locale, productName }) =>
    t('emails.weeklySummary.subject', {
      product: productName,
      from: day(locale, from),
      to: day(locale, to),
    }),
  Body: ({ from, to, numbers, pages, link, ctx }) => {
    const { t, locale } = ctx;
    const page = pages[locale] ?? [];
    return (
      <>
        <Text style={textStyle}>
          {t('emails.weeklySummary.intro', {
            product: ctx.productName,
            from: day(locale, from),
            to: day(locale, to),
          })}
        </Text>
        {page.length > 0 ? (
          page.map((paragraph) => (
            <Text key={paragraph} style={textStyle}>
              {paragraph}
            </Text>
          ))
        ) : (
          <Text style={textStyle}>{t('emails.weeklySummary.numbersOnly')}</Text>
        )}
        {lines(numbers, t, locale).map((line) => (
          <Text key={line} style={{ ...textStyle, margin: '0 0 4px' }}>
            {line}
          </Text>
        ))}
        <Text style={{ ...textStyle, marginTop: 16 }}>
          {t('emails.weeklySummary.open', { link })}
        </Text>
      </>
    );
  },
});
