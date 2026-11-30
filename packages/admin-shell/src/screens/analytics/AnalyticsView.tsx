// Analytics: people active per day, week and month (from the product's activity events), live
// sessions and their minutes (with `realtime`), and use by language. Counts only: no one is named.
// AI spend lives in AI › Usage and costs. A view: props in, UI out.
import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Meter } from '../../components/Meter.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { Page } from '../../components/Page.tsx';
import { SparkBars } from '../../components/SparkBars.tsx';
import { captionText, monoText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { AnalyticsData, DayValue } from './types.ts';

export interface AnalyticsViewProps extends AnalyticsData {
  /** Open AI › Usage and costs; absent without the `ai` feature. */
  onAiUsage?: () => void;
  /** Loading or error, shown instead of the numbers. */
  state?: ReactNode;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const DAY: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeZone: 'UTC' };
const SHORT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', timeZone: 'UTC' };

function useDays() {
  const { locale } = useLocale();
  const f = useFormat();
  return {
    long: (day: string) => formatDate(locale, `${day}T00:00:00Z`, DAY),
    bars: (days: readonly DayValue[]) =>
      days.map((d) => ({
        key: d.day,
        value: d.value,
        text: `${formatDate(locale, `${d.day}T00:00:00Z`, SHORT)}: ${f.number(d.value)}`,
      })),
  };
}

function Languages({ rows }: { rows: AnalyticsData['languages'] }) {
  const t = useT();
  const f = useFormat();
  const total = rows.reduce((sum, r) => sum + r.people, 0);
  return (
    <DataList
      label={t('admin.analytics.languages.title')}
      cols={[
        { k: t('admin.analytics.languages.title'), w: 'minmax(0,1.4fr)' },
        { k: t('admin.analytics.languages.people'), w: 'minmax(0,0.8fr)', end: true },
        { k: t('admin.analytics.languages.share'), w: 'minmax(0,2fr)' },
      ]}
      rows={rows.map((r) => {
        const share = total ? r.people / total : 0;
        const pct = f.percent(share);
        return {
          id: r.locale,
          cells: [
            { v: f.language(r.locale) },
            { v: r.people, el: f.number(r.people) },
            {
              v: share,
              el: (
                <span style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                  <Meter value={r.people} max={total} label={pct} />
                  <span style={{ ...caption, minWidth: 'var(--space-10)' }}>{pct}</span>
                </span>
              ),
            },
          ],
        };
      })}
      empty={t('admin.analytics.languages.none')}
    />
  );
}

export function AnalyticsView({ onAiUsage, state, ...data }: AnalyticsViewProps) {
  const t = useT();
  const f = useFormat();
  const days = useDays();
  const range = t('admin.analytics.range', { from: days.long(data.from), to: days.long(data.to) });
  const n = (x: number) => f.number(x);
  return (
    <Page
      audit={false}
      title={t('admin.rail.analytics')}
      sub={t('admin.analytics.sub')}
      actions={
        onAiUsage && (
          <Button size="sm" variant="ghost" iconEnd="chevron-right" onClick={onAiUsage}>
            {t('admin.analytics.aiUsage')}
          </Button>
        )
      }
    >
      {state ?? (
        <>
          <span style={caption}>{range}</span>
          <Metrics
            label={t('admin.analytics.active.title')}
            items={[
              {
                label: t('admin.analytics.active.day'),
                value: n(data.active.day),
                detail: (
                  <SparkBars
                    label={t('admin.analytics.active.daily')}
                    bars={days.bars(data.active.daily)}
                  />
                ),
              },
              { label: t('admin.analytics.active.week'), value: n(data.active.week) },
              { label: t('admin.analytics.active.month'), value: n(data.active.month) },
            ]}
          />
          <span style={caption}>
            {t('admin.analytics.active.counted', { count: data.activity.length })}{' '}
            <span translate="no" style={monoText}>
              {data.activity.join(', ')}
            </span>
          </span>
          {data.sessions && (
            <Metrics
              label={t('admin.analytics.sessions.title')}
              items={[
                {
                  label: t('admin.analytics.sessions.count'),
                  value: n(data.sessions.count),
                  detail: (
                    <SparkBars
                      label={t('admin.analytics.sessions.daily')}
                      bars={days.bars(data.sessions.daily)}
                    />
                  ),
                },
                {
                  label: t('admin.analytics.sessions.minutes'),
                  value: n(data.sessions.minutes),
                  detail: (
                    <SparkBars
                      label={t('admin.analytics.sessions.dailyMinutes')}
                      bars={days.bars(data.sessions.dailyMinutes)}
                    />
                  ),
                },
                {
                  label: t('admin.analytics.sessions.average'),
                  value: t('admin.analytics.sessions.minutesEach', {
                    minutes: n(
                      data.sessions.count
                        ? Math.round(data.sessions.minutes / data.sessions.count)
                        : 0,
                    ),
                  }),
                },
              ]}
            />
          )}
          <Languages rows={data.languages} />
        </>
      )}
    </Page>
  );
}
