// Content › Runs (the `generation` feature): every run, newest first, read again while one works,
// and "Start a run". The address keeps the open run (`?run=<id>`), so a link opens it.
import { listGenerationRuns } from '@buffcore/contracts/generation';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { usePagedRoute } from '../../hooks.ts';
import { useSearchParams } from '../../router.ts';
import { useNames } from '../inbox/useNames.ts';
import { useKinds } from './navigate.ts';
import { runRow } from './RunsMap.ts';
import { RunScreen } from './RunsRun.tsx';
import { useRunStart } from './RunsStart.tsx';
import { RunsView } from './RunsView.tsx';

function RunsList({ onOpen }: { onOpen: (runId: string) => void }) {
  const { api } = useAdmin();
  const kinds = useKinds();
  const names = useNames();
  const confirm = useConfirm(useDescribeError());
  const runs = usePagedRoute(api, listGenerationRuns, { limit: 25 });
  const start = useRunStart(kinds, confirm, onOpen);
  return (
    <RunsView
      runs={runs.items.map(runRow)}
      kinds={kinds}
      names={names}
      onOpen={onOpen}
      onStart={start.open}
      hasMore={runs.hasMore}
      loadingMore={runs.loadingMore}
      onMore={runs.more}
      state={
        runs.isPending ? (
          <Loading />
        ) : runs.error ? (
          <ErrorState error={runs.error} onRetry={runs.refetch} />
        ) : undefined
      }
      notice={confirm.notice}
      overlay={
        <>
          {start.sheet}
          {confirm.dialog}
        </>
      }
    />
  );
}

export function RunsScreen() {
  const [search, setSearch] = useSearchParams();
  if (search.run)
    return <RunScreen key={search.run} runId={search.run} onBack={() => setSearch({})} />;
  return <RunsList onOpen={(run) => setSearch({ run })} />;
}
