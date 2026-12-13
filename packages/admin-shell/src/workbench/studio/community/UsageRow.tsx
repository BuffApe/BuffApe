// Settings' one row for Usage data (C8): opens the page; absent outside the local studio.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { useUsagePage } from './UsageProvider.tsx';

export function UsageRow() {
  const t = useT();
  const open = useUsagePage();
  if (!open) return null;
  return (
    <Button
      variant="ghost"
      fullWidth
      onClick={open}
      style={{ justifyContent: 'flex-start', textAlign: 'start', gap: 'var(--space-3)' }}
    >
      <Icon name="list-checks" size="var(--icon-md)" />
      <span style={{ flex: 1 }}>{t('studio.usage.page')}</span>
      <Icon name="chevron-right" size="var(--icon-sm)" />
    </Button>
  );
}
