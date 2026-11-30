import { useT } from '@buffcore/i18n/react';
import { AppFrame, Banner, Button, Page, useTheme } from '@buffcore/ui';
import { useState } from 'react';
import { ActivityIndicator, Linking } from 'react-native';
import { useShell } from './context.ts';
import { StaffView } from './notices/StaffView.tsx';

/**
 * The shell's whole-page states, before the app shows: loading, offline, a preview that ended, and
 * staff signed in with no member account.
 */

export function Loading() {
  const t = useT();
  const theme = useTheme();
  return (
    <AppFrame>
      <Page align="center">
        <ActivityIndicator
          accessibilityLabel={t('shell.loading')}
          color={theme.color['brand-solid']}
        />
      </Page>
    </AppFrame>
  );
}

export function Offline({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <AppFrame>
      <Page width="narrow" align="center">
        <Banner tone="error">{t('shell.offline')}</Banner>
        <Button variant="secondary" icon="refresh-cw" onPress={onRetry}>
          {t('shell.retry')}
        </Button>
      </Page>
    </AppFrame>
  );
}

/** The preview's token ended (15 minutes, unless the admin console renewed it). */
export function PreviewEnded() {
  const t = useT();
  return (
    <AppFrame>
      <Page width="narrow" align="center">
        <Banner tone="attention">{t('shell.preview.ended')}</Banner>
      </Page>
    </AppFrame>
  );
}

/** Staff signed in with no member account: sign out (then sign in as a member), or the console. */
export function Staff({ email, consoleUrl }: { email: string; consoleUrl: string | undefined }) {
  const { signOut } = useShell();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <StaffView
      email={email}
      signingOut={signingOut}
      onSignOut={() => {
        setSigningOut(true);
        void signOut();
      }}
      {...(consoleUrl ? { onConsole: () => void Linking.openURL(consoleUrl) } : {})}
    />
  );
}
