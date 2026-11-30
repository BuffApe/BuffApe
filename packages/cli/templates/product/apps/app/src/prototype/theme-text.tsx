import { useT } from '@buffcore/i18n/react';
import { AppFrame, Page, Text } from '@buffcore/ui';

export function ThemeTextShowcase() {
  const t = useT();
  return (
    <AppFrame>
      <Page density="compact">
        <Text variant="heading-1">{t('prototype.themeText.title')}</Text>
        <Text color="BrandInk">{t('prototype.themeText.sample')}</Text>
      </Page>
    </AppFrame>
  );
}
