// AI › Usage and costs: what AI cost today and this month, by day over 30 days, and this month by
// purpose, class, provider or model, with each purpose's daily cap beside today's spend. A purpose
// at its cap is named at the top: its calls get the product's fallback until the day ends. A view.
import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { DayBars } from '../../components/DayBars.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { Page } from '../../components/Page.tsx';
import { useFormat } from '../../hooks.ts';
import type { UsageBy, UsageSummary } from './profile-types.ts';
import { UsageBreakdown } from './UsageBreakdown.tsx';

export interface AiUsageViewProps {
  usage: UsageSummary;
  by: UsageBy;
  onBy: (by: UsageBy) => void;
  /** Loading or error, shown instead of the numbers. */
  state?: ReactNode;
}

/** Days are UTC dates; shown short, in the reader's language. */
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', timeZone: 'UTC' };

export function AiUsageView({ usage, by, onBy, state }: AiUsageViewProps) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  const capped = usage.purposes.filter(
    (p) => p.dailyCapMicroUsd !== null && p.todayMicroUsd >= p.dailyCapMicroUsd,
  );
  const max = Math.max(0, ...usage.days.map((d) => d.costMicroUsd));
  const last = usage.days.length - 1;
  return (
    <Page audit={false} title={t('admin.rail.aiUsage')} sub={t('admin.ai.usage.sub')}>
      {state ?? (
        <>
          {capped.length > 0 && (
            <Banner tone="attention" title={t('admin.ai.usage.cappedTitle', { n: capped.length })}>
              {t('admin.ai.usage.cappedBody', {
                n: capped.length,
                purposes: f.list(capped.map((p) => p.purpose)),
              })}
            </Banner>
          )}
          <Metrics
            label={t('admin.ai.usage.spend')}
            items={[
              {
                label: t('admin.ai.usage.today'),
                value: f.spend(usage.today.costMicroUsd),
                detail: t('admin.ai.usage.calls', { n: usage.today.calls }),
              },
              {
                label: t('admin.ai.usage.month'),
                value: f.spend(usage.month.costMicroUsd),
                detail: t('admin.ai.usage.calls', { n: usage.month.calls }),
              },
              {
                label: t('admin.ai.usage.monthTokens'),
                value: f.number(usage.month.tokensIn + usage.month.tokensOut),
                detail: t('admin.ai.tokens', {
                  input: f.number(usage.month.tokensIn),
                  output: f.number(usage.month.tokensOut),
                }),
              },
            ]}
          />
          <DayBars
            label={t('admin.ai.usage.byDay')}
            maxText={t('admin.ai.usage.highest', { amount: f.spend(max) })}
            bars={usage.days.map((d, i) => ({
              key: d.day,
              value: d.costMicroUsd,
              day: formatDate(locale, `${d.day}T00:00:00Z`, DAY),
              text: f.spend(d.costMicroUsd),
              // A label a week apart, counted back from today.
              tick: (last - i) % 7 === 0,
            }))}
          />
          <UsageBreakdown usage={usage} by={by} onBy={onBy} />
        </>
      )}
    </Page>
  );
}
