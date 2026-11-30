// Operations › Errors: groups by status (count, people, last seen, release); a group's
// occurrences with the scrubbed stack and request ID; resolve, ignore, reopen.
import { ERROR_STATUSES, listErrorGroups } from '@buffcore/contracts/errors';
import { useAdmin } from '../../admin-context.ts';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { ErrorGroupScreen } from './ErrorGroupScreen.tsx';
import { ErrorsView } from './ErrorsView.tsx';
import type { ErrorStatus } from './types.ts';

function ErrorListScreen({
  status,
  onStatus,
  onOpen,
}: {
  status: ErrorStatus;
  onStatus: (s: ErrorStatus) => void;
  onOpen: (id: string) => void;
}) {
  const { api } = useAdmin();
  const groups = usePagedRoute(api, listErrorGroups, { status });
  return (
    <Page>
      <ErrorsView
        status={status}
        onStatus={onStatus}
        groups={groups.items}
        onOpen={onOpen}
        hasMore={groups.hasMore}
        loadingMore={groups.loadingMore}
        onMore={groups.more}
        state={
          groups.isPending ? (
            <Loading />
          ) : groups.error ? (
            <ErrorState error={groups.error} onRetry={groups.refetch} />
          ) : undefined
        }
      />
    </Page>
  );
}

/** The list, or one group when `?group=` is set; the status tab is `?status=`. */
export function ErrorsScreen() {
  const [search, setSearch] = useSearchParams();
  const status = (ERROR_STATUSES as readonly string[]).includes(search.status ?? '')
    ? (search.status as ErrorStatus)
    : 'open';
  const keep: Record<string, string> = status === 'open' ? {} : { status };
  if (search.group)
    return <ErrorGroupScreen groupId={search.group} onBack={() => setSearch(keep)} />;
  return (
    <ErrorListScreen
      status={status}
      onStatus={(s) => setSearch(s === 'open' ? {} : { status: s })}
      onOpen={(id) => setSearch({ ...keep, group: id })}
    />
  );
}
