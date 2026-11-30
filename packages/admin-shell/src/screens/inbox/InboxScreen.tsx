// Inbox: what needs a person. The address keeps the status (`?status=`), the kind (`?kind=`) and
// the open item (`?item=`), so a link opens the same view and Back keeps the filters.
import { type InboxRow, listInbox } from '@buffcore/contracts/inbox';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { InboxView } from './InboxView.tsx';
import { ItemScreen } from './ItemScreen.tsx';
import { useNames } from './useNames.ts';

type Status = InboxRow['status'];

/** The kinds BuffCore opens, so the filter lists them before any has come in. */
const CORE_KINDS = ['set_review'];

/** Search parameters without the defaults (open, every kind), so a plain inbox has a plain address. */
const filters = (status: Status, kind: string): Record<string, string> => ({
  ...(status === 'resolved' ? { status } : {}),
  ...(kind ? { kind } : {}),
});

function InboxList({
  status,
  kind,
  onChange,
  onOpen,
}: {
  status: Status;
  kind: string;
  onChange: (status: Status, kind: string) => void;
  onOpen: (itemId: string) => void;
}) {
  const { api, me } = useAdmin();
  const names = useNames();
  const items = usePagedRoute(api, listInbox, { limit: 25, status, ...(kind ? { kind } : {}) });
  const kinds = [
    ...new Set([...CORE_KINDS, ...items.items.map((i) => i.kind), ...(kind ? [kind] : [])]),
  ];
  return (
    <InboxView
      items={items.items}
      status={status}
      onStatus={(next) => onChange(next, kind)}
      kind={kind}
      kinds={kinds}
      onKind={(next) => onChange(status, next)}
      meId={me.user.id}
      names={names}
      onOpen={onOpen}
      hasMore={items.hasMore}
      loadingMore={items.loadingMore}
      onMore={items.more}
      state={
        items.isPending ? (
          <Loading />
        ) : items.error ? (
          <ErrorState error={items.error} onRetry={items.refetch} />
        ) : undefined
      }
    />
  );
}

export function InboxScreen() {
  const [search, setSearch] = useSearchParams();
  const status: Status = search.status === 'resolved' ? 'resolved' : 'open';
  const kind = search.kind ?? '';
  if (search.item)
    return <ItemScreen itemId={search.item} onBack={() => setSearch(filters(status, kind))} />;
  return (
    <InboxList
      status={status}
      kind={kind}
      onChange={(nextStatus, nextKind) => setSearch(filters(nextStatus, nextKind))}
      onOpen={(item) => setSearch({ ...filters(status, kind), item })}
    />
  );
}
