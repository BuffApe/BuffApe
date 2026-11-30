// Operations › Failed jobs (E5) for prototype scenes: the dead-letter list, the empty list, and
// the question asked before dropping one. Exported
// through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { type DeadJobRow, DeadJobsView } from './DeadJobsView.tsx';

export { type DeadJobRow, DeadJobsView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface DeadJobsSceneProps {
  jobs: readonly DeadJobRow[];
  /** Ask before running one again, or dropping it, by ID. */
  asking?: { action: 'retry' | 'drop'; id: string };
}

function Asking({ job, action }: { job: DeadJobRow; action: 'retry' | 'drop' }) {
  const t = useT();
  return (
    <ConfirmDialog
      title={t(`admin.jobs.ask.${action}.title`, { name: job.name })}
      changes={[t(`admin.jobs.ask.${action}.change`)]}
      {...(action === 'retry' ? {} : { undo: t('admin.jobs.ask.drop.undo') })}
      ok={t(`admin.jobs.${action}`)}
      danger={action === 'drop'}
      onOk={noop}
      onCancel={noop}
    />
  );
}

/** The dead-letter list, with a question as the props say. */
export function DeadJobsScene({ jobs, asking }: DeadJobsSceneProps) {
  const job = asking && jobs.find((j) => j.id === asking.id);
  return (
    <DeadJobsView
      jobs={jobs}
      onRetry={noop}
      onDrop={noop}
      overlay={job && asking ? <Asking job={job} action={asking.action} /> : null}
    />
  );
}
