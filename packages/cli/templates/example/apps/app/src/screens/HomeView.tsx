import { useT } from '@buffcore/i18n/react';
import { AppFrame, Button, IconButton, Page, Text, TopBar } from '@buffcore/ui';

/** Home: a starting point, with the way to the tasks when the product has them. */
export function HomeView({
  name,
  onSettings,
  onTasks,
}: {
  name: string;
  onSettings: () => void;
  /** The reference `tasks` module (`ape create --example`); a product without it passes none. */
  onTasks?: () => void;
}) {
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
        {onTasks ? (
          <Button variant="secondary" icon="list-checks" onPress={onTasks}>
            {t('app.home.tasks')}
          </Button>
        ) : null}
        <Text>{t('app.home.next')}</Text>
      </Page>
    </AppFrame>
  );
}
