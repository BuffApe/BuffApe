// The Overview, the Owner's first screen: high flags pinned until resolved, what waits in each inbox
// view, AI spend today, honest status, the week, and the product's own panels. A view: props in,
// UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Meter } from '../../components/Meter.tsx';
import { Metrics } from '../../components/Metrics.tsx';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { SeverityBadge, TitleCell } from '../inbox/queue-parts.tsx';
import type { FlagRow } from '../inbox/queue-types.ts';
import type {
  OverviewNeeds,
  OverviewService,
  OverviewSpend,
  OverviewTarget,
  OverviewWeek,
} from './types.ts';
import { WeekPanel } from './WeekPanel.tsx';

export interface OverviewViewProps {
  /** Open high flags, oldest first: they stay here until resolved. */
  pinned: readonly FlagRow[];
  needs: OverviewNeeds;
  /** Null without the `ai` feature. */
  spend: OverviewSpend | null;
  status: readonly OverviewService[];
  week: OverviewWeek | null;
  onOpen: (target: OverviewTarget) => void;
  onOpenFlag: (flag: FlagRow) => void;
  /** The product's panels (`createAdmin({ overview })`), each with its title. */
  panels?: ReactNode;
}

type OverviewViewInput = OverviewViewProps & {
  disabledServices?: readonly Pick<OverviewService, 'key' | 'name'>[];
};

const grid = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))',
  gap: 'var(--space-4)',
  alignItems: 'start',
} as const;

function Pinned({
  flags,
  onOpenFlag,
}: {
  flags: readonly FlagRow[];
  onOpenFlag: (flag: FlagRow) => void;
}) {
  const t = useT();
  const f = useFormat();
  return (
    <>
      <Banner tone="attention" title={t('admin.overview.pinnedTitle', { count: flags.length })}>
        {t('admin.overview.pinnedHelp')}
      </Banner>
      <DataList
        label={t('admin.overview.pinned')}
        cols={[
          { k: t('admin.overview.pinned'), w: 'minmax(0,2.4fr)' },
          { k: t('admin.inbox.cols.severity'), w: 'minmax(0,1fr)' },
          { k: t('admin.inbox.cols.raised'), w: 'minmax(0,1.3fr)' },
        ]}
        rows={flags.map((flag) => ({
          id: flag.id,
          cells: [
            { v: flag.subject, el: <TitleCell title={flag.subject} displayId={flag.displayId} /> },
            { el: <SeverityBadge severity={flag.severity} /> },
            { v: f.dateTime(flag.raisedAt), sort: flag.raisedAt },
          ],
        }))}
        onRow={(row) => {
          const flag = flags.find((x) => x.id === row.id);
          if (flag) onOpenFlag(flag);
        }}
      />
    </>
  );
}

function Needs({
  needs,
  onOpen,
}: {
  needs: OverviewNeeds;
  onOpen: (target: OverviewTarget) => void;
}) {
  const t = useT();
  const f = useFormat();
  const rows: [OverviewTarget, number, string?][] = [
    [
      'safety',
      needs.safety,
      needs.high ? t('admin.overview.needs.high', { count: needs.high }) : undefined,
    ],
    ['support', needs.support],
    ...(needs.drafts === null ? [] : [['drafts', needs.drafts] as [OverviewTarget, number]]),
    ['alerts', needs.alerts],
    ['reviews', needs.reviews],
  ];
  return (
    <DataList
      label={t('admin.overview.needs.title')}
      cols={[
        { k: t('admin.overview.needs.where'), w: 'minmax(0,2fr)' },
        { k: t('admin.overview.needs.waiting'), w: 'minmax(0,1.4fr)', end: true },
      ]}
      rows={rows.map(([target, count, note]) => ({
        id: target,
        cells: [
          { v: t(`admin.overview.needs.${target}`) },
          {
            v: count,
            el: count ? (
              <span
                style={{
                  display: 'inline-flex',
                  gap: 'var(--space-2)',
                  flexWrap: 'wrap',
                  justifyContent: 'flex-end',
                }}
              >
                {note && (
                  <Badge tone="attention" icon="triangle-alert">
                    {note}
                  </Badge>
                )}
                <Badge tone="info">
                  {needs.more?.includes(target)
                    ? t('admin.overview.needs.atLeast', { count })
                    : f.number(count)}
                </Badge>
              </span>
            ) : (
              <Badge icon="circle-check">{t('admin.overview.needs.none')}</Badge>
            ),
          },
        ],
      }))}
      onRow={(row) => onOpen(row.id as OverviewTarget)}
    />
  );
}

function Spend({ spend }: { spend: OverviewSpend }) {
  const t = useT();
  const f = useFormat();
  return (
    <Metrics
      label={t('admin.overview.spend.title')}
      items={[
        {
          label: t('admin.overview.spend.today'),
          value: f.spend(spend.todayMicro),
          detail:
            spend.capMicro === null ? (
              t('admin.overview.spend.noCap')
            ) : (
              <span style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                <Meter
                  value={spend.todayMicro}
                  max={spend.capMicro}
                  tone={spend.todayMicro >= spend.capMicro ? 'attention' : 'brand'}
                  label={t('admin.overview.spend.ofCap', { cap: f.spend(spend.capMicro) })}
                />
                {t('admin.overview.spend.ofCap', { cap: f.spend(spend.capMicro) })}
              </span>
            ),
        },
        { label: t('admin.overview.spend.month'), value: f.spend(spend.monthMicro) },
      ]}
    />
  );
}

export function OverviewView({
  pinned,
  needs,
  spend,
  status,
  disabledServices = [],
  week,
  onOpen,
  onOpenFlag,
  panels,
}: OverviewViewInput) {
  const t = useT();
  const services = [
    ...status,
    ...disabledServices.map((row) => ({ ...row, status: 'off' as const })),
  ];
  return (
    <Page audit={false} title={t('admin.rail.overview')} sub={t('admin.overview.sub')}>
      {pinned.length > 0 && <Pinned flags={pinned} onOpenFlag={onOpenFlag} />}
      <Needs needs={needs} onOpen={onOpen} />
      <div style={grid}>
        {spend && <Spend spend={spend} />}
        <Panel
          title={t('admin.overview.status.title')}
          action={
            <Button size="sm" variant="ghost" onClick={() => onOpen('status')}>
              {t('admin.overview.status.open')}
            </Button>
          }
        >
          {services.map((s) => (
            <span
              key={s.key}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 'var(--space-3)',
                flexWrap: 'wrap',
              }}
            >
              <span style={bodyText}>{s.name}</span>
              {s.status === 'off' ? (
                <Badge icon="power">{t('admin.ops.status.off')}</Badge>
              ) : (
                <Badge status={s.status} />
              )}
            </span>
          ))}
        </Panel>
      </div>
      <WeekPanel week={week} />
      {panels}
    </Page>
  );
}
