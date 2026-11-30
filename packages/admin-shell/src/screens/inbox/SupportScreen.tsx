// Inbox › Support: reports that landed in Support, open ones oldest first, closed ones newest
// first, each with where its reply stands. The address keeps the tab and the open report.
import { listReports } from '@buffcore/contracts/inbox';
import { useAdmin } from '../../admin-context.ts';
import { usePagedRoute } from '../../hooks.ts';
import { listState, useQueueAddress } from './queue-address.tsx';
import { useLookup, useProfileNames } from './queue-lookup.ts';
import { reportRow } from './queue-map.ts';
import { ReportLoader, useReplyDrafts } from './ReportScreen.tsx';
import { SupportView } from './SupportView.tsx';

function SupportList({ tab, onTab, onOpen }: ReturnType<typeof useQueueAddress>['list']) {
  const { api } = useAdmin();
  const open = tab === 'open';
  const reports = usePagedRoute(api, listReports, {
    status: open ? 'open' : 'resolved',
    order: open ? 'oldest' : 'newest',
    limit: 25,
  });
  const waiting = useReplyDrafts();
  const lookup = useLookup({ profiles: useProfileNames(reports.items.map((r) => r.accountId)) });
  return (
    <SupportView
      reports={reports.items.map((row) => reportRow(row, waiting(row.itemId, row.id), lookup))}
      tab={tab}
      onTab={onTab}
      onOpen={(report) => onOpen(report.id)}
      hasMore={reports.hasMore}
      loadingMore={reports.loadingMore}
      onMore={reports.more}
      state={listState(reports)}
    />
  );
}

export function SupportScreen() {
  const { item, list, back } = useQueueAddress();
  return item ? <ReportLoader itemId={item} onBack={back} /> : <SupportList {...list} />;
}
