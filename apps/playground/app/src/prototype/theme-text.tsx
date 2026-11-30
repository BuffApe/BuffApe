import { useT } from '@buffcore/i18n/react';
import { AppFrame, Page, Text } from '@buffcore/ui';

export function ThemeTextShowcase() {
  const t = useT();
  return (
    <AppFrame>
      <Page density="compact">
        <Text variant="heading-1">{t('playground.design.themeText.title')}</Text>
        <Text color="note-ink">{t('playground.design.themeText.sample')}</Text>
      </Page>
    </AppFrame>
  );
}
