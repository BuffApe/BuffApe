import { errorText, useShell } from '@buffcore/app-shell';
import { useT } from '@buffcore/i18n/react';
import { useAction, useRoute } from '@buffcore/sdk/react';
import { router } from 'expo-router';
import { useState } from 'react';
import { createTask, listTasks } from '../../../api/src/modules/tasks/contract.ts';
import { TasksView } from '../screens/TasksView.tsx';

/** /tasks: the view, wired to the routes. Adding a task reloads the list. */
export default function Tasks() {
  const t = useT();
  const { api } = useShell();
  const tasks = useRoute(api, listTasks, { query: { limit: 50 } });
  const create = useAction(api, createTask, [listTasks.path]);
  const [draft, setDraft] = useState('');
  const error = tasks.error ?? create.error;
  return (
    <TasksView
      tasks={tasks.data?.items ?? []}
      loading={tasks.isPending}
      draft={draft}
      onDraft={setDraft}
      adding={create.isPending}
      onAdd={() => create.mutate({ body: { title: draft } }, { onSuccess: () => setDraft('') })}
      error={error ? errorText(error, t) : undefined}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    />
  );
}
