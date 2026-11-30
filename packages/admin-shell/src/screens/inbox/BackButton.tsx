// The way back from one inbox item to the list, keeping the list's filters.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';

export function BackButton({ onBack }: { onBack: () => void }) {
  const t = useT();
  return (
    <Button variant="ghost" icon="arrow-left" onClick={onBack}>
      {t('admin.inbox.back')}
    </Button>
  );
}
