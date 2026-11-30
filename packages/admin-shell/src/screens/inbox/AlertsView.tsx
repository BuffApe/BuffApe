// Inbox › Alerts: operations problems, such as an AI purpose reaching its daily cap. Each closes by
// itself once the problem is over; opening one goes where it can be dealt with. A view: props in,
// UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { caption, EndedBadge, LoadMore, stack, TitleCell } from './queue-parts.tsx';
import type { AlertRow } from './queue-types.ts';
import type { QueueTab } from './SafetyView.tsx';

export interface AlertsViewProps {
  alerts: readonly AlertRow[];
  tab: QueueTab;
  onTab: (tab: QueueTab) => void;
  onOpen: (alert: AlertRow) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

/** How an alert ended: by itself, or closed by a person. */
function Closed({ alert }: { alert: AlertRow }) {
  const t = useT();
  const f = useFormat();
  if (!alert.closedAt) return <EndedBadge ended={null} />;
  return (
    <span style={{ ...stack, alignItems: 'flex-start' }}>
      <Badge tone="success" icon="circle-check">
        {t('admin.inbox.ended.closed')}
      </Badge>
      <span style={caption}>
        {alert.closedBy
          ? t('admin.inbox.alerts.closedBy', {
              name: alert.closedBy,
              date: f.dateTime(alert.closedAt),
            })
          : t('admin.inbox.alerts.closedItself', { date: f.dateTime(alert.closedAt) })}
      </span>
    </span>
  );
}

export function AlertsView({
  alerts,
  tab,
  onTab,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: AlertsViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <Page audit={false} title={t('admin.rail.alerts')} sub={t('admin.inbox.alerts.sub')}>
      <Tabs
        label={t('admin.inbox.alerts.tabs')}
        tabs={[
          ['open', t('admin.inbox.tab.open')],
          ['closed', t('admin.inbox.tab.closed')],
        ]}
        value={tab}
        onChange={onTab}
      />
      {state ?? (
        <DataList
          label={t('admin.inbox.alerts.listLabel')}
          cols={[
            { k: t('admin.inbox.cols.alert'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.inbox.cols.what'), w: 'minmax(0,2.2fr)' },
            { k: t('admin.inbox.cols.raised'), w: 'minmax(0,1.2fr)' },
            { k: t('admin.inbox.field.status'), w: 'minmax(0,1.4fr)' },
          ]}
          rows={alerts.map((alert) => ({
            id: alert.id,
            cells: [
              { v: alert.title, el: <TitleCell title={alert.title} displayId={alert.displayId} /> },
              {
                v: alert.detail,
                el: <span style={{ whiteSpace: 'normal' }}>{alert.detail}</span>,
              },
              { v: f.dateTime(alert.raisedAt), sort: alert.raisedAt },
              { el: <Closed alert={alert} /> },
            ],
          }))}
          onRow={(row) => {
            const alert = alerts.find((x) => x.id === row.id);
            if (alert) onOpen(alert);
          }}
          empty={
            tab === 'open' ? t('admin.inbox.alerts.empty') : t('admin.inbox.alerts.noneClosed')
          }
        />
      )}
      {!state && <LoadMore hasMore={hasMore} loadingMore={loadingMore} onMore={onMore} />}
    </Page>
  );
}
