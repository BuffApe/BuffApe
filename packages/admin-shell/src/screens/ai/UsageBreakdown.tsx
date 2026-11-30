// This month's AI spend grouped by purpose, class, provider or model, each with its share. By
// purpose, today's spend sits beside the purpose's daily cap. A view.
import { formatNumber } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { type DataCell, DataList } from '../../components/DataList.tsx';
import { Meter } from '../../components/Meter.tsx';
import { captionText } from '../../components/styles.ts';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { Code, ModelName, Stack } from './ProfileBits.tsx';
import { type PurposeToday, USAGE_BY, type UsageBy, type UsageSummary } from './profile-types.ts';

export interface UsageBreakdownProps {
  usage: UsageSummary;
  by: UsageBy;
  onBy: (by: UsageBy) => void;
}

/** Today's spend of the daily cap: the numbers, a meter, and a badge once it is reached. */
function TodayCell({ today }: { today: PurposeToday | undefined }) {
  const t = useT();
  const f = useFormat();
  if (!today) return <>{t('admin.common.none')}</>;
  const cap = today.dailyCapMicroUsd;
  if (cap === null) {
    return (
      <Stack>
        {f.spend(today.todayMicroUsd)}
        <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t('admin.ai.usage.noCap')}
        </span>
      </Stack>
    );
  }
  const words = t('admin.ai.usage.ofCap', {
    spent: f.spend(today.todayMicroUsd),
    cap: f.spend(cap),
  });
  const reached = today.todayMicroUsd >= cap;
  return (
    <Stack>
      <span style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        {words}
        {reached && <Badge tone="attention">{t('admin.ai.usage.capped')}</Badge>}
      </span>
      <Meter
        value={today.todayMicroUsd}
        max={cap}
        label={words}
        tone={reached ? 'attention' : 'brand'}
      />
    </Stack>
  );
}

export function UsageBreakdown({ usage, by, onBy }: UsageBreakdownProps) {
  const t = useT();
  const f = useFormat();
  const { locale } = useLocale();
  const month = usage.month.costMicroUsd;
  const share = (n: number) =>
    formatNumber(locale, month > 0 ? n / month : 0, { style: 'percent', maximumFractionDigits: 1 });
  const groups = usage.groups[by];
  const today = new Map(usage.purposes.map((p) => [p.purpose, p]));
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <Tabs
        label={t('admin.ai.usage.byLabel')}
        value={by}
        onChange={onBy}
        tabs={USAGE_BY.map((b) => [b, t(`admin.ai.usage.by.${b}`)] as const)}
      />
      <DataList
        label={t('admin.ai.usage.listLabel', { by: t(`admin.ai.usage.by.${by}`) })}
        cols={[
          { k: t(`admin.ai.usage.col.${by}`), w: 'minmax(0,1.4fr)' },
          ...(by === 'purpose' ? [{ k: t('admin.ai.usage.todayCap'), w: 'minmax(0,1.6fr)' }] : []),
          { k: t('admin.ai.usage.month'), end: true },
          { k: t('admin.ai.usage.share'), w: 'minmax(0,1.2fr)' },
          { k: t('admin.ai.totals.calls'), end: true, w: 'minmax(0,0.7fr)' },
          { k: t('admin.ai.cols.tokens'), end: true, w: 'minmax(0,1.3fr)' },
        ]}
        rows={groups.map((g) => {
          const name: DataCell = {
            v: g.key,
            el:
              by === 'model' && g.provider ? (
                <ModelName candidate={{ provider: g.provider, model: g.key }} />
              ) : (
                <Code>{g.key}</Code>
              ),
          };
          return {
            id: g.key,
            cells: [
              name,
              ...(by === 'purpose'
                ? [
                    {
                      v: today.get(g.key)?.todayMicroUsd ?? 0,
                      el: <TodayCell today={today.get(g.key)} />,
                    },
                  ]
                : []),
              { v: f.spend(g.costMicroUsd), sort: g.costMicroUsd },
              {
                v: g.costMicroUsd,
                el: (
                  <Stack>
                    {share(g.costMicroUsd)}
                    <Meter
                      value={g.costMicroUsd}
                      max={month}
                      label={t('admin.ai.usage.shareOf', { share: share(g.costMicroUsd) })}
                    />
                  </Stack>
                ),
              },
              { v: f.number(g.calls), sort: g.calls },
              {
                v: g.tokensIn + g.tokensOut,
                el: t('admin.ai.tokens', {
                  input: f.number(g.tokensIn),
                  output: f.number(g.tokensOut),
                }),
              },
            ],
          };
        })}
        empty={t('admin.ai.usage.empty')}
      />
    </section>
  );
}
