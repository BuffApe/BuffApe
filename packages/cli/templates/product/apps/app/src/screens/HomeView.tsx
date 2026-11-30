import { useT } from '@buffcore/i18n/react';
import { AppFrame, IconButton, Page, Text, TopBar } from '@buffcore/ui';

/** Home: the member's starting point, with the way to Settings. */
export function HomeView({ name, onSettings }: { name: string; onSettings: () => void }) {
  const t = useT();
  return (
    <AppFrame
      topBar={
        <TopBar
          width="reading"
          title={t('app.home.title')}
          actions={
            <IconButton icon="settings" label={t('app.home.settings')} onPress={onSettings} />
          }
        />
      }
    >
      <Page>
        <Text variant="heading-1">{t('app.home.hello', { name })}</Text>
        <Text>{t('app.home.next')}</Text>
      </Page>
    </AppFrame>
  );
}
