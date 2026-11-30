// The Overview's week: the last full week's numbers, and the summary written each Monday (a page
// per Owner language; with AI off, the numbers alone).
import { formatDate } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Metrics } from '../../components/Metrics.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import type { OverviewWeek } from './types.ts';

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;

/** A week's days are calendar days (`YYYY-MM-DD`, UTC). */
const DAY: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeZone: 'UTC' };

export function WeekPanel({ week }: { week: OverviewWeek | null }) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  if (!week) {
    return (
      <Panel title={t('admin.overview.week.title')}>
        <span style={caption}>{t('admin.overview.week.none')}</span>
      </Panel>
    );
  }
  const n = (x: number) => f.number(x);
  const range = t('admin.overview.week.range', {
    from: formatDate(locale, `${week.from}T00:00:00Z`, DAY),
    to: formatDate(locale, `${week.to}T00:00:00Z`, DAY),
  });
  return (
    <>
      <Metrics
        label={range}
        items={[
          ...(week.activeUsers === null
            ? []
            : [{ label: t('admin.overview.week.activeUsers'), value: n(week.activeUsers) }]),
          ...(week.sessions === null
            ? []
            : [{ label: t('admin.overview.week.sessions'), value: n(week.sessions) }]),
          { label: t('admin.overview.week.reports'), value: n(week.reports) },
          { label: t('admin.overview.week.flags'), value: n(week.flags) },
          ...(week.aiCostMicro === null
            ? []
            : [{ label: t('admin.overview.week.aiCost'), value: f.spend(week.aiCostMicro) }]),
          { label: t('admin.overview.week.newErrors'), value: n(week.newErrors) },
        ]}
      />
      <Panel title={t('admin.overview.week.title')}>
        {week.summary && week.summary.paragraphs.length > 0 ? (
          <>
            {week.summary.paragraphs.map((p) => (
              <p key={p} style={{ ...bodyText, margin: 0 }}>
                {p}
              </p>
            ))}
            <span style={caption}>
              {t('admin.overview.week.written', { date: f.dateTime(week.summary.writtenAt) })}
            </span>
          </>
        ) : (
          <span style={caption}>{t('admin.overview.week.numbersOnly')}</span>
        )}
      </Panel>
    </>
  );
}
