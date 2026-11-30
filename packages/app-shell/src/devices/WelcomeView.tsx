import { useT } from '@buffcore/i18n/react';
import { AppFrame, BigChoice, Page, Text, TopBar, useTextDir } from '@buffcore/ui';

export interface WelcomeViewProps {
  /** A member signs in: the device becomes theirs (member mode). */
  onSignIn: () => void;
  /** Pair this device with a code a member made: it becomes a device in profile mode. */
  onEnterCode: () => void;
}

/** A device that isn't set up: sign in, or enter a code from a member's device. */
export function WelcomeView({ onSignIn, onEnterCode }: WelcomeViewProps) {
  const t = useT();
  const textDir = useTextDir();
  return (
    <AppFrame topBar={<TopBar title={t('shell.devices.welcome.title')} />}>
      <Page width="narrow" align="center">
        <Text {...textDir} variant="heading-1">
          {t('shell.devices.welcome.heading')}
        </Text>
        <Text {...textDir} color="text-muted">
          {t('shell.devices.welcome.intro')}
        </Text>
        <BigChoice
          icon="user"
          title={t('shell.devices.welcome.signIn')}
          sub={t('shell.devices.welcome.signInSub')}
          onPress={onSignIn}
          testID="welcome-sign-in"
        />
        <BigChoice
          icon="keyboard"
          title={t('shell.devices.welcome.code')}
          sub={t('shell.devices.welcome.codeSub')}
          onPress={onEnterCode}
          testID="welcome-code"
        />
      </Page>
    </AppFrame>
  );
}
