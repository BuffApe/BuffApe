// Work › Tasks: every account's tasks. The view takes props and renders; the screen below wires
// it to the route. Registered in main.tsx's `sections`. It names no person: BuffCore offers a
// product's module no name lookup, and the console shows no ID in its place (ape-admin-screen).
import {
  Button,
  DataList,
  ErrorState,
  Loading,
  Page,
  useAdmin,
  useFormat,
  usePagedRoute,
} from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { listAllTasks, type Task } from '../../api/src/modules/tasks/contract.ts';

export interface TasksViewProps {
  tasks: readonly Task[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onMore?: () => void;
  /** Loading or an error, shown instead of the list. */
  state?: ReactNode;
}

export function TasksView({ tasks, hasMore, loadingMore, onMore, state }: TasksViewProps) {
  const t = useT();
  const f = useFormat();
  return (
    <Page title={t('tasks.admin.title')}>
      {state ?? (
        <>
          <DataList
            label={t('tasks.admin.title')}
            cols={[{ k: t('tasks.admin.added') }, { k: t('tasks.admin.task'), w: 'minmax(0,2fr)' }]}
            rows={tasks.map((task) => ({
              id: task.id,
              cells: [{ v: f.dateTime(task.createdAt), sort: task.createdAt }, { v: task.title }],
            }))}
            empty={t('tasks.admin.empty')}
          />
          {hasMore && onMore ? (
            <div>
              <Button variant="secondary" loading={Boolean(loadingMore)} onClick={onMore}>
                {t('admin.common.loadMore')}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Page>
  );
}

export function TasksScreen() {
  const { api } = useAdmin();
  const tasks = usePagedRoute(api, listAllTasks, { limit: 50 });
  return (
    <TasksView
      tasks={tasks.items}
      hasMore={tasks.hasMore}
      loadingMore={tasks.loadingMore}
      onMore={tasks.more}
      state={
        tasks.isPending ? (
          <Loading />
        ) : tasks.error ? (
          <ErrorState error={tasks.error} onRetry={tasks.refetch} />
        ) : undefined
      }
    />
  );
}
