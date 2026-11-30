// One generation run, read from the API and read again every few seconds while it works: its
// items' checks, QA and cost, cancel (asked first), and the way to its set, its items and, once
// done and while its set is in review, its review in the Inbox.
import {
  cancelGenerationRun,
  getGenerationRun,
  listGenerationRuns,
} from '@buffcore/contracts/generation';
import { listInbox } from '@buffcore/contracts/inbox';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { Page } from '../../components/Page.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { INBOX_PATH } from '../inbox/navigate.ts';
import { useNames } from '../inbox/useNames.ts';
import { useOpen } from '../people/navigate.ts';
import { BackButton } from './labels.tsx';
import { ITEMS_PATH, SETS_PATH, useKinds } from './navigate.ts';
import { RUN_POLL_MS, runDetail } from './RunsMap.ts';
import { RunView } from './RunView.tsx';
import { useRunConfirms } from './runConfirms.ts';

const working = (status: string | undefined) => status === 'queued' || status === 'running';

export function RunScreen({ runId, onBack }: { runId: string; onBack: () => void }) {
  const t = useT();
  const { api } = useAdmin();
  const kinds = useKinds();
  const names = useNames();
  const open = useOpen();
  const words = useRunConfirms();
  const confirm = useConfirm(useDescribeError());
  const run = useRoute(
    api,
    getGenerationRun,
    { params: { runId } },
    { refetchInterval: (q) => (working(q.state.data?.status) ? RUN_POLL_MS : false) },
  );
  const cancel = useAction(api, cancelGenerationRun, [
    getGenerationRun.path,
    listGenerationRuns.path,
  ]);
  const setId = run.data?.setId;
  // Done, and its set still in review (or regenerating an item sent back): its Inbox item is
  // what "Open the review" opens.
  const setState = run.data?.setState;
  const review = useRoute(
    api,
    listInbox,
    { query: { ref: `content_set:${setId}`, status: 'open', limit: 1 } },
    {
      enabled: run.data?.status === 'done' && (setState === 'in_review' || setState === 'qa'),
    },
  );
  const reviewId = review.data?.items[0]?.id;

  if (!run.data)
    return (
      <Page
        audit={false}
        actions={<BackButton label={t('admin.generation.runs.back')} onBack={onBack} />}
      >
        {run.error ? (
          <ErrorState error={run.error} onRetry={() => void run.refetch()} />
        ) : (
          <Loading />
        )}
      </Page>
    );
  const shown = runDetail(run.data, t);
  return (
    <RunView
      run={shown}
      kinds={kinds}
      names={names}
      onBack={onBack}
      onOpenItem={(item) => open(ITEMS_PATH, { item })}
      onOpenSet={() => open(SETS_PATH, { set: shown.setId })}
      onOpenReview={() => open(INBOX_PATH, reviewId ? { item: reviewId } : { kind: 'set_review' })}
      onCancel={() =>
        confirm.ask({
          ...words.cancel(shown),
          run: () => cancel.mutateAsync({ params: { runId } }),
        })
      }
      notice={confirm.notice}
      overlay={confirm.dialog}
    />
  );
}
