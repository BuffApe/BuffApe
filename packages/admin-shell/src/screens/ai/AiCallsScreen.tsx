// AI › Calls: the log read from the API, with totals for the filters; `?call=` opens one call.
// The filters live in the address (`?purpose=…&status=…&ref=…`), so a link can name a session.
import { AI_STATUSES, aiCallTotals, listAiCalls } from '@buffcore/contracts/ai';
import { useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { ErrorState, Loading } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { AiCallsView } from './AiCallsView.tsx';
import { CallDetail } from './CallDetail.tsx';
import type { AiCallFilters, AiStatus } from './types.ts';

/** The filters in the address; an unknown status filters nothing. */
function filtersOf(search: Record<string, string | undefined>): AiCallFilters {
  const { purpose, status, ref } = search;
  return {
    ...(purpose ? { purpose } : {}),
    ...(status && (AI_STATUSES as readonly string[]).includes(status)
      ? { status: status as AiStatus }
      : {}),
    ...(ref ? { ref } : {}),
  };
}

function CallList({
  filters,
  onFilters,
  onOpen,
}: {
  filters: AiCallFilters;
  onFilters: (f: AiCallFilters) => void;
  onOpen: (callId: string) => void;
}) {
  const { api } = useAdmin();
  const calls = usePagedRoute(api, listAiCalls, { limit: 50, ...filters });
  const totals = useRoute(api, aiCallTotals, { query: filters });
  return (
    <AiCallsView
      calls={calls.items}
      {...(totals.data ? { totals: totals.data } : {})}
      filters={filters}
      onFilters={onFilters}
      onOpen={onOpen}
      hasMore={calls.hasMore}
      loadingMore={calls.loadingMore}
      onMore={calls.more}
      state={
        calls.isPending ? (
          <Loading />
        ) : calls.error ? (
          <ErrorState error={calls.error} onRetry={calls.refetch} />
        ) : undefined
      }
    />
  );
}

export function AiCallsScreen() {
  const [search, setSearch] = useSearchParams();
  const filters = filtersOf(search);
  const keep = filters as Record<string, string>;
  if (search.call)
    return (
      <CallDetail
        callId={search.call}
        onBack={() => setSearch(keep)}
        onOpen={(call) => setSearch({ ...keep, call })}
      />
    );
  return (
    <CallList
      key={JSON.stringify(filters)}
      filters={filters}
      onFilters={(next) => setSearch(next as Record<string, string>)}
      onOpen={(call) => setSearch({ ...keep, call })}
    />
  );
}
