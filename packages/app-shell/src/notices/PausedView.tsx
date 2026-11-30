import { useT } from '@buffcore/i18n/react';
import { ActionBar, AppFrame, Button, Page, Text, TopBar, useTextDir } from '@buffcore/ui';

export interface PausedViewProps {
  /** The profile's name, as the picker shows it. */
  name: string;
  /** Back to the picker (`403 profile_paused` answered every request acting as this profile). */
  onOther: () => void;
}

/** A paused profile on a device in profile mode: what happened, and who can turn it back on. */
export function PausedView({ name, onOther }: PausedViewProps) {
  const t = useT();
  const textDir = useTextDir();
  return (
    <AppFrame
      topBar={<TopBar title={t('shell.notices.paused.title')} />}
      actionBar={
        <ActionBar primary={<Button onPress={onOther}>{t('shell.notices.paused.other')}</Button>} />
      }
    >
      <Page width="narrow" align="center">
        <Text {...textDir} variant="heading-1">
          {t('shell.notices.paused.heading', { name })}
        </Text>
        <Text {...textDir}>{t('shell.notices.paused.body')}</Text>
      </Page>
    </AppFrame>
  );
}
