import { useT } from '@buffcore/i18n/react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Button } from '../../components/Button.tsx';
import type { AssistantViewProps } from './AssistantView.tsx';

export function RunBar({ onStop, plan }: Pick<AssistantViewProps, 'onStop' | 'plan'>) {
  const t = useT();
  return (
    <ActionBar
      status={t('admin.assistant.stopHelp')}
      primary={
        <Button
          variant="danger"
          onClick={onStop}
          disabled={Boolean(plan?.stoppedBy) && !plan?.steps.some((s) => s.state === 'waiting')}
        >
          {t('admin.assistant.stop')}
        </Button>
      }
    />
  );
}
