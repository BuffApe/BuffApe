import { useT } from '@buffcore/i18n/react';
import { ActionBar, AppFrame, Button, Page, Text, TopBar, useTextDir } from '@buffcore/ui';

export interface StaffViewProps {
  /** The staff member's email, as signed in. */
  email: string;
  /** Sign out here, then sign in as a member. */
  onSignOut: () => void;
  signingOut?: boolean;
  /** Open the admin console (the shell's `console` address); without it, no button. */
  onConsole?: () => void;
}

/**
 * Signed in as staff, not as a member (v0.7.2): on the web the app shares the API's sign-in with
 * the admin console, so an operator with no account of their own sees this instead of the member
 * screens, which would have nothing to load.
 */
export function StaffView({ email, onSignOut, signingOut = false, onConsole }: StaffViewProps) {
  const t = useT();
  const textDir = useTextDir();
  return (
    <AppFrame
      topBar={<TopBar title={t('shell.notices.staff.title')} />}
      actionBar={
        <ActionBar
          secondary={
            onConsole ? (
              <Button variant="secondary" onPress={onConsole}>
                {t('shell.notices.staff.console')}
              </Button>
            ) : null
          }
          primary={
            <Button loading={signingOut} onPress={onSignOut}>
              {t('shell.notices.staff.signOut')}
            </Button>
          }
        />
      }
    >
      <Page width="narrow" align="center">
        <Text {...textDir} variant="heading-1">
          {t('shell.notices.staff.heading')}
        </Text>
        <Text {...textDir}>{t('shell.notices.staff.body', { email })}</Text>
      </Page>
    </AppFrame>
  );
}
