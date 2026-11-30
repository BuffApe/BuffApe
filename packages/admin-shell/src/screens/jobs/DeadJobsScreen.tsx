// Operations › Failed jobs, read from the ops module's routes (the list `ape jobs` shows): run one
// again or drop it, each asked first.
import { dropDeadJob, listDeadJobs, retryDeadJob } from '@buffcore/contracts/ops';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { type DeadJobRow, DeadJobsView } from './DeadJobsView.tsx';

export function DeadJobsScreen() {
  const { api } = useAdmin();
  const t = useT();
  const read = useRoute(api, listDeadJobs, {});
  const retry = useAction(api, retryDeadJob, [listDeadJobs.path]);
  const drop = useAction(api, dropDeadJob, [listDeadJobs.path]);
  const confirm = useConfirm(useDescribeError());
  const ask = (action: 'retry' | 'drop', job: DeadJobRow) =>
    confirm.ask({
      title: t(`admin.jobs.ask.${action}.title`, { name: job.name }),
      changes: [t(`admin.jobs.ask.${action}.change`)],
      ...(action === 'drop' ? { undo: t('admin.jobs.ask.drop.undo'), danger: true } : {}),
      ok: t(`admin.jobs.${action}`),
      run: () => (action === 'retry' ? retry : drop).mutateAsync({ params: { jobId: job.id } }),
    });
  const state = read.isPending ? (
    <Loading />
  ) : read.error ? (
    <ErrorState error={read.error} onRetry={() => void read.refetch()} />
  ) : undefined;
  return (
    <DeadJobsView
      jobs={read.data?.items ?? []}
      onRetry={(job) => ask('retry', job)}
      onDrop={(job) => ask('drop', job)}
      notice={confirm.notice}
      overlay={confirm.dialog}
      {...(state ? { state } : {})}
    />
  );
}
