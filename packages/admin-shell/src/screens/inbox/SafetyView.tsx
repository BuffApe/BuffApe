// Inbox › Safety: flags the product raised, open ones by severity and then oldest first, decided
// ones newest first. Subjects never name a person. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { DataList } from '../../components/DataList.tsx';
import { Page } from '../../components/Page.tsx';
import { Tabs } from '../../components/Tabs.tsx';
import { useFormat } from '../../hooks.ts';
import { EndedBadge, LoadMore, SeverityBadge, TitleCell, useAboutText } from './queue-parts.tsx';
import type { FlagRow } from './queue-types.ts';

export type QueueTab = 'open' | 'closed';

export interface SafetyViewProps {
  /** In the server's order: open by severity then age; closed newest first. */
  flags: readonly FlagRow[];
  tab: QueueTab;
  onTab: (tab: QueueTab) => void;
  onOpen: (flag: FlagRow) => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or error, shown instead of the list. */
  state?: ReactNode;
}

export function SafetyView({
  flags,
  tab,
  onTab,
  onOpen,
  hasMore,
  loadingMore,
  onMore,
  state,
}: SafetyViewProps) {
  const t = useT();
  const f = useFormat();
  const about = useAboutText();
  return (
    <Page audit={false} title={t('admin.rail.safety')} sub={t('admin.inbox.safety.sub')}>
      <Tabs
        label={t('admin.inbox.safety.tabs')}
        tabs={[
          ['open', t('admin.inbox.tab.open')],
          ['closed', t('admin.inbox.tab.decided')],
        ]}
        value={tab}
        onChange={onTab}
      />
      {state ?? (
        <DataList
          label={t('admin.inbox.safety.listLabel')}
          cols={[
            { k: t('admin.inbox.cols.flag'), w: 'minmax(0,2fr)' },
            { k: t('admin.inbox.cols.severity'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.about'), w: 'minmax(0,1.4fr)' },
            { k: t('admin.inbox.cols.assignee'), w: 'minmax(0,1fr)' },
            { k: t('admin.inbox.cols.raised'), w: 'minmax(0,1.3fr)' },
            ...(tab === 'closed'
              ? [{ k: t('admin.inbox.cols.decision'), w: 'minmax(0,1.4fr)' }]
              : []),
          ]}
          rows={flags.map((flag) => ({
            id: flag.id,
            cells: [
              {
                v: flag.subject,
                el: <TitleCell title={flag.subject} displayId={flag.displayId} />,
              },
              { v: flag.severity, el: <SeverityBadge severity={flag.severity} /> },
              { v: about(flag.about) },
              { v: flag.assignee ?? t('admin.inbox.assignee.nobody') },
              { v: f.dateTime(flag.raisedAt), sort: flag.raisedAt },
              ...(tab === 'closed' ? [{ el: <EndedBadge ended={flag.decision} /> }] : []),
            ],
          }))}
          onRow={(row) => {
            const flag = flags.find((x) => x.id === row.id);
            if (flag) onOpen(flag);
          }}
          empty={
            tab === 'open' ? t('admin.inbox.safety.empty') : t('admin.inbox.safety.noneDecided')
          }
        />
      )}
      {!state && <LoadMore hasMore={hasMore} loadingMore={loadingMore} onMore={onMore} />}
    </Page>
  );
}
