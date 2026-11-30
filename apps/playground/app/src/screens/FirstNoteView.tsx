import { useT } from '@buffcore/i18n/react';
import { ActionBar, AppFrame, Button, Page, Text, TopBar, useTextDir } from '@buffcore/ui';

export interface FirstNoteViewProps {
  /** The name the person signed up with. */
  name: string;
  onWrite: () => void;
  onLater: () => void;
}

/**
 * The playground's first screen after sign-up: the slot the shell hands to the product once a new
 * account is ready (E2), in place of the shell's own "Account ready". A view: props in, UI out.
 */
export function FirstNoteView({ name, onWrite, onLater }: FirstNoteViewProps) {
  const t = useT();
  const textDir = useTextDir();
  return (
    <AppFrame
      topBar={<TopBar width="narrow" title={t('playground.first.title')} />}
      actionBar={
        <ActionBar
          secondary={
            <Button variant="ghost" onPress={onLater}>
              {t('playground.first.later')}
            </Button>
          }
          primary={<Button onPress={onWrite}>{t('playground.first.write')}</Button>}
        />
      }
    >
      <Page width="narrow" align="center">
        <Text variant="heading-1" {...textDir}>
          {t('playground.first.heading', { name })}
        </Text>
        <Text {...textDir}>{t('playground.first.body')}</Text>
        <Text variant="body-sm" color="text-muted" {...textDir}>
          {t('playground.first.private')}
        </Text>
      </Page>
    </AppFrame>
  );
}
