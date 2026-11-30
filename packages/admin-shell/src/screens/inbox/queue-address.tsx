// What Safety, Support, AI drafts and Alerts keep in the address: the tab (`?tab=closed`; open
// is the default, so a plain list has a plain address) and the open item (`?item=<id>`). Back
// returns to the list on the same tab.
import type { ReactNode } from 'react';
import { ErrorState, Loading } from '../../components/states.tsx';
import { useSearchParams } from '../../router.ts';
import type { QueueTab } from './SafetyView.tsx';

const tabParams = (tab: QueueTab): Record<string, string> => (tab === 'closed' ? { tab } : {});

export function useQueueAddress() {
  const [search, setSearch] = useSearchParams();
  const tab: QueueTab = search.tab === 'closed' ? 'closed' : 'open';
  return {
    item: search.item,
    back: () => setSearch(tabParams(tab)),
    list: {
      tab,
      onTab: (next: QueueTab) => setSearch(tabParams(next)),
      onOpen: (item: string) => setSearch({ ...tabParams(tab), item }),
    },
  };
}

/** Loading or a failed read, shown in place of a list. */
export function listState(read: {
  isPending: boolean;
  error: unknown;
  refetch: () => void;
}): ReactNode | undefined {
  if (read.isPending) return <Loading />;
  if (read.error) return <ErrorState error={read.error} onRetry={read.refetch} />;
  return undefined;
}
