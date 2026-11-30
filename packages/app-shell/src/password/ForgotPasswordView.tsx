import { useT } from '@buffcore/i18n/react';
import {
  ActionBar,
  AppFrame,
  Banner,
  Button,
  IconButton,
  Page,
  Text,
  TextField,
  TopBar,
  useTextDir,
} from '@buffcore/ui';
import { passwordNote } from '../signup/SignUpView.tsx';

/**
 * Why the last step didn't work. `wrongCode` also covers a code out of time or tries; `tooCommon`
 * is a new password found in known leaks.
 */
export type ForgotPasswordError = 'wrongCode' | 'tooMany' | 'tooShort' | 'tooCommon' | 'offline';

export interface ForgotPasswordViewProps {
  /** `email`: ask for a code. `code`: the code and the new password. `done`: changed. */
  step: 'email' | 'code' | 'done';
  email: string;
  code: string;
  password: string;
  /** The product's shortest password (the sign-in library's `minPasswordLength`). */
  minLength: number;
  onEmail: (value: string) => void;
  onCode: (value: string) => void;
  onPassword: (value: string) => void;
  /** Email a code (`POST /v1/auth/email-otp/request-password-reset`). */
  onSend: () => void;
  /** Set the new password (`POST /v1/auth/email-otp/reset-password`). */
  onSave: () => void;
  /** Back to sign-in; on `done`, sign in with the new password. */
  onSignIn: () => void;
  busy?: boolean;
  error?: ForgotPasswordError;
  /** A new code went out. */
  resent?: boolean;
  /** The new password has shown up in known leaks: `refuse` keeps Save off; `warn` only says so. */
  leak?: 'refuse' | 'warn';
}

/**
 * Forgot password, as a view: the email, then the emailed code with a new password, then done.
 * The words never say whether the address has an account (IDENTITY_ACCESS.md).
 */
export function ForgotPasswordView(props: ForgotPasswordViewProps) {
  const { step, email, code, password, minLength, busy = false, error, resent, leak } = props;
  const t = useT();
  const textDir = useTextDir();
  const ready =
    step === 'email'
      ? email.trim().length > 0
      : step === 'code'
        ? code.trim().length > 0 && password.length > 0 && leak !== 'refuse'
        : true;
  const primary = step === 'email' ? props.onSend : step === 'code' ? props.onSave : props.onSignIn;
  const submit = () => {
    if (ready && !busy) primary();
  };
  const errorText =
    error === 'offline'
      ? t('shell.offline')
      : error
        ? t(`shell.password.${error}`, { min: minLength })
        : null;
  return (
    <AppFrame
      topBar={
        <TopBar
          title={t(step === 'done' ? 'shell.password.doneTitle' : 'shell.password.title')}
          leading={
            step === 'done' ? null : (
              <IconButton icon="arrow-left" label={t('shell.back')} onPress={props.onSignIn} />
            )
          }
        />
      }
      actionBar={
        <ActionBar
          secondary={
            step === 'code' ? (
              <Button variant="ghost" onPress={props.onSend} disabled={busy}>
                {t('shell.password.resend')}
              </Button>
            ) : null
          }
          primary={
            <Button onPress={submit} loading={busy} disabled={!ready}>
              {t(
                step === 'email'
                  ? 'shell.password.send'
                  : step === 'code'
                    ? 'shell.password.save'
                    : 'shell.password.signIn',
              )}
            </Button>
          }
        />
      }
    >
      <Page width="narrow" align="center">
        {errorText ? <Banner tone="attention">{errorText}</Banner> : null}
        {resent && !error ? <Banner tone="success">{t('shell.password.resent')}</Banner> : null}
        {step === 'email' ? (
          <>
            <Text {...textDir}>{t('shell.password.emailIntro')}</Text>
            <TextField
              label={t('shell.password.email')}
              type="email"
              value={email}
              onChange={props.onEmail}
              onSubmit={submit}
              autoFocus
            />
          </>
        ) : step === 'code' ? (
          <>
            <Text {...textDir}>{t('shell.password.codeIntro', { email })}</Text>
            <TextField
              label={t('shell.password.code')}
              type="code"
              value={code}
              onChange={props.onCode}
              autoFocus
            />
            <TextField
              label={t('shell.password.newPassword')}
              {...passwordNote(t, leak, t('shell.password.newPasswordHelp', { min: minLength }))}
              type="new-password"
              value={password}
              onChange={props.onPassword}
              onSubmit={submit}
            />
          </>
        ) : (
          <Text {...textDir}>{t('shell.password.done')}</Text>
        )}
      </Page>
    </AppFrame>
  );
}
