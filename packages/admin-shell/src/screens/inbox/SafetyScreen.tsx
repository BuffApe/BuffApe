// Inbox › Safety: flags read from the inbox, open ones in Safety's order (highest severity, then
// oldest), decided ones newest first. The address keeps the tab (`?tab=closed`) and the open flag
// (`?item=`), so a link (a page) opens the flag itself.
import { listInbox } from '@buffcore/contracts/inbox';
import { useAdmin } from '../../admin-context.ts';
import { usePagedRoute } from '../../hooks.ts';
import { FlagLoader } from './FlagScreen.tsx';
import { listState, useQueueAddress } from './queue-address.tsx';
import { useLookup, useProfileNames } from './queue-lookup.ts';
import { flagRow } from './queue-map.ts';
import { SafetyView } from './SafetyView.tsx';

function SafetyList({ tab, onTab, onOpen }: ReturnType<typeof useQueueAddress>['list']) {
  const { api } = useAdmin();
  const open = tab === 'open';
  const flags = usePagedRoute(api, listInbox, {
    kind: 'flag',
    status: open ? 'open' : 'resolved',
    order: open ? 'severity' : 'newest',
    limit: 25,
  });
  const lookup = useLookup({ profiles: useProfileNames(flags.items.map((f) => f.accountId)) });
  return (
    <SafetyView
      flags={flags.items.map((row) => flagRow(row, lookup))}
      tab={tab}
      onTab={onTab}
      onOpen={(flag) => onOpen(flag.id)}
      hasMore={flags.hasMore}
      loadingMore={flags.loadingMore}
      onMore={flags.more}
      state={listState(flags)}
    />
  );
}

export function SafetyScreen() {
  const { item, list, back } = useQueueAddress();
  return item ? <FlagLoader itemId={item} onBack={back} /> : <SafetyList {...list} />;
}
