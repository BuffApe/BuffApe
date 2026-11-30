// Inbox › Support: problems people reported from the app, open ones oldest first, each with where
// its reply stands. The text is on the report's page, never in the list. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/Badge.tsx';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { LoadMore, TitleCell } from './queue-parts.tsx';
import type { ReportReply, ReportRow } from './queue-types.ts';
import type { QueueTab } from './SafetyView.tsx';

export interface SupportViewProps {
  reports: readonly ReportRow[];
  tab: QueueTab;
  onTab: (tab: QueueTab) => void;
  onOpen: (report: ReportRow) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

/** Where a report's reply stands, as a badge. */
export function ReplyBadge({ reply }: { reply: ReportReply }) {
  const t = useT();
  switch (reply.state) {
    case 'drafted':
      return (
        <Badge tone="attention" icon="pencil">
          {t('admin.inbox.reply.drafted')}
        </Badge>
      );
    case 'drafting':
      return (
        <Badge tone="info" icon="loader-circle">
          {t('admin.inbox.reply.drafting')}
        </Badge>
      );
    case 'sent':
      return (
        <Badge tone="success" icon="circle-check">
          {t('admin.inbox.reply.sent')}
        </Badge>
      );
    case 'closed':
      return (
        <Badge tone="neutral" icon="circle-check">
          {t('admin.inbox.reply.closed')}
        </Badge>
      );
    default:
      return <Badge icon="mail">{t('admin.inbox.reply.none')}</Badge>;
  }
}

export function SupportView({
  reports,
  tab,
  onTab,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: SupportViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <Page audit={false} title={t('admin.rail.support')} sub={t('admin.inbox.support.sub')}>
      <Tabs
        label={t('admin.inbox.support.tabs')}
        tabs={[
          ['open', t('admin.inbox.tab.open')],
          ['closed', t('admin.inbox.tab.closed')],
        ]}
        value={tab}
        onChange={onTab}
      />
      {state ?? (
        <DataList
          label={t('admin.inbox.support.listLabel')}
          cols={[
            { k: t('admin.inbox.cols.category'), w: 'minmax(0,1.6fr)' },
            { k: t('admin.inbox.cols.from'), w: 'minmax(0,1.3fr)' },
            { k: t('admin.inbox.field.language'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.received'), w: 'minmax(0,1.3fr)' },
            { k: t('admin.inbox.cols.reply'), w: 'minmax(0,1.2fr)' },
          ]}
          rows={reports.map((report) => ({
            id: report.id,
            cells: [
              {
                v: report.category,
                el: <TitleCell title={report.category} displayId={report.displayId} />,
              },
              { v: report.from },
              { v: f.language(report.locale) },
              { v: f.dateTime(report.receivedAt), sort: report.receivedAt },
              { el: <ReplyBadge reply={report.reply} /> },
            ],
          }))}
          onRow={(row) => {
            const report = reports.find((x) => x.id === row.id);
            if (report) onOpen(report);
          }}
          empty={
            tab === 'open' ? t('admin.inbox.support.empty') : t('admin.inbox.support.noneClosed')
          }
        />
      )}
      {!state && <LoadMore hasMore={hasMore} loadingMore={loadingMore} onMore={onMore} />}
    </Page>
  );
}
