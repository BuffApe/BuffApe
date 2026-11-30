import { formatDateTime } from '@buffcore/i18n';
import { useLocale, useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  Text,
  TextField,
  TopBar,
} from '@buffcore/ui';

export interface TasksViewProps {
  tasks: readonly { id: string; title: string; createdAt: string }[];
  loading: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onAdd: () => void;
  adding: boolean;
  error?: string;
  onBack: () => void;
}

/** The member's tasks, as a view: props in, UI out (the route in src/app/tasks.tsx wires it). */
export function TasksView(props: TasksViewProps) {
  const { tasks, loading, draft, onDraft, onAdd, adding, error, onBack } = props;
  const t = useT();
  const { locale } = useLocale();
  return (
    <AppFrame
      topBar={
        <TopBar
          leading={<IconButton icon="arrow-left" label={t('tasks.back')} onPress={onBack} />}
          title={t('tasks.title')}
        />
      }
      actionBar={
        <ActionBar
          primary={
            <Button onPress={onAdd} loading={adding} disabled={!draft.trim()}>
              {t('tasks.add')}
            </Button>
          }
        />
      }
    >
      <Page>
        {error ? <Banner tone="error">{error}</Banner> : null}
        <TextField label={t('tasks.new')} value={draft} onChange={onDraft} onSubmit={onAdd} />
        {loading ? (
          <Text color="text-muted">{t('tasks.loading')}</Text>
        ) : tasks.length === 0 ? (
          <Text color="text-muted">{t('tasks.empty')}</Text>
        ) : (
          tasks.map((task) => (
            <Text key={task.id}>
              {t('tasks.item', {
                title: task.title,
                added: formatDateTime(locale, task.createdAt),
              })}
            </Text>
          ))
        )}
      </Page>
    </AppFrame>
  );
}
