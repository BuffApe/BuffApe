// The Overview, the Owner's first screen (version P1), wired to the inbox, status and AI usage
// routes. A high flag stays pinned while the inbox lists it open; deciding it in Safety unpins it.
import { useT } from '@buffcore/i18n/react';
import { useAdmin } from '../../admin-context.ts';
import { Page } from '../../components/Page.tsx';
import { Panel } from '../../components/Panel.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { INBOX_PATH } from '../inbox/navigate.ts';
import { useLookup } from '../inbox/queue-lookup.ts';
import { flagRow } from '../inbox/queue-map.ts';
import { useOpen } from '../people/navigate.ts';
import { OverviewView } from './OverviewView.tsx';
import type { OverviewTarget } from './types.ts';
import { useOverview } from './useOverview.ts';

/** Where each line leads: an inbox view (Reviews filtered to content sets), or Status. */
const TARGETS: Record<OverviewTarget, [string, Record<string, string>]> = {
  safety: ['/inbox/safety', {}],
  support: ['/inbox/support', {}],
  drafts: ['/automation/approvals', {}],
  alerts: ['/inbox/alerts', {}],
  reviews: [INBOX_PATH, { kind: 'set_review' }],
  status: ['/operations/status', {}],
};

/** The product's own panels (`createAdmin({ overview })`), after BuffCore's. */
function ProductPanels() {
  const { overview } = useAdmin();
  const t = useT();
  return overview.map(({ key, title, Panel: Body }) => (
    <Panel key={key} title={t(title)}>
      <Body />
    </Panel>
  ));
}

export function OverviewScreen() {
  const t = useT();
  const go = useOpen();
  const { data, error, retry } = useOverview();
  // The pinned list shows a flag's subject, severity and age, so no names are looked up.
  const lookup = useLookup();
  if (!data)
    return (
      <Page audit={false} title={t('admin.rail.overview')}>
        {error ? <ErrorState error={error} onRetry={retry} /> : <Loading />}
      </Page>
    );
  const counted: [OverviewTarget, { more: boolean } | null][] = [
    ['safety', data.flags],
    ['support', data.reports],
    ['drafts', data.drafts],
    ['alerts', data.alerts],
    ['reviews', data.reviews],
  ];
  const more = counted.filter(([, v]) => v?.more).map(([k]) => k);
  return (
    <OverviewView
      pinned={data.pinned.map((row) => flagRow(row, lookup))}
      needs={{
        safety: data.flags.items.length,
        high: data.pinned.length,
        support: data.reports.items.length,
        drafts: data.drafts ? data.drafts.items.length : null,
        alerts: data.alerts.items.length,
        reviews: data.reviews.items.length,
        more,
      }}
      spend={data.spend}
      status={data.status}
      week={data.week}
      onOpen={(target) => go(...TARGETS[target])}
      onOpenFlag={(flag) => go('/inbox/safety', { item: flag.id })}
      panels={<ProductPanels />}
    />
  );
}
