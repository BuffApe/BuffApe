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
} from '@buffcore/ui';
import { ProviderButtons, type SignInProvider } from './signup/ProviderButtons.tsx';

export interface SignInViewProps {
  /**
   * `password`: email and password. `code`: the emailed code that confirms the email.
   * `sign-in-code`: the emailed code that signs in (products that offer `email-code`).
   */
  step: 'password' | 'code' | 'sign-in-code';
  email: string;
  password: string;
  code: string;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  onCode: (value: string) => void;
  /** Sign in, or confirm the code. */
  onSubmit: () => void;
  onResend: () => void;
  onBack: () => void;
  /** Back from the first step, when sign-in was opened from another screen (a device's welcome). */
  onLeave?: () => void;
  /** Present when the product offers signing in with an emailed code. */
  onEmailCode?: () => void;
  /** "Forgot your password?": opens the reset (ForgotPasswordView). */
  onForgotPassword?: () => void;
  /** "New here? Create an account": opens sign-up (SignUpView), when the product offers it. */
  onSignUp?: () => void;
  /** Apple and Google, when the Owner turned them on (E2). */
  providers?: readonly SignInProvider[];
  onProvider?: (provider: SignInProvider) => void;
  /** Too many wrong passwords: signing in with one waits this long; a reset works at once. */
  locked?: { minutes: number };
  busy?: boolean;
  error?: string;
  notice?: string;
}

/** Sign-in, as a view: props in, UI out. */
export function SignInView({
  step,
  email,
  password,
  code,
  onEmail,
  onPassword,
  onCode,
  onSubmit,
  onResend,
  onBack,
  onLeave,
  onEmailCode,
  onForgotPassword,
  onSignUp,
  providers,
  onProvider,
  locked,
  busy = false,
  error,
  notice,
}: SignInViewProps) {
  const t = useT();
  const codeStep = step !== 'password';
  const back = codeStep ? onBack : onLeave;
  const ready = codeStep
    ? code.trim().length > 0
    : !locked && email.trim().length > 0 && password.length > 0;
  const submit = () => {
    if (ready && !busy) onSubmit();
  };
  const secondary = codeStep ? (
    <Button variant="ghost" onPress={onResend} disabled={busy}>
      {t('shell.signIn.resend')}
    </Button>
  ) : onEmailCode ? (
    <Button variant="ghost" onPress={onEmailCode} disabled={busy || !email.trim()}>
      {t('shell.signIn.emailCode')}
    </Button>
  ) : null;
  return (
    <AppFrame
      topBar={
        <TopBar
          width="narrow"
          title={t(codeStep ? 'shell.signIn.codeTitle' : 'shell.signIn.title')}
          leading={
            back ? <IconButton icon="arrow-left" label={t('shell.back')} onPress={back} /> : null
          }
        />
      }
      actionBar={
        <ActionBar
          secondary={secondary}
          primary={
            <Button onPress={submit} loading={busy} disabled={!ready}>
              {t(step === 'code' ? 'shell.signIn.confirm' : 'shell.signIn.submit')}
            </Button>
          }
        />
      }
    >
      <Page width="narrow" align="center">
        {error ? <Banner tone="error">{error}</Banner> : null}
        {notice ? <Banner tone="success">{notice}</Banner> : null}
        {locked && !codeStep ? (
          <Banner tone="attention">{t('shell.signIn.locked', { minutes: locked.minutes })}</Banner>
        ) : null}
        {!codeStep && providers && onProvider ? (
          <ProviderButtons providers={providers} onProvider={onProvider} busy={busy} />
        ) : null}
        {codeStep ? (
          <>
            <Text>
              {t(step === 'code' ? 'shell.signIn.codeIntro' : 'shell.signIn.signInCodeIntro', {
                email,
              })}
            </Text>
            <TextField
              label={t('shell.signIn.code')}
              type="code"
              value={code}
              onChange={onCode}
              onSubmit={submit}
              autoFocus
            />
          </>
        ) : (
          <>
            <TextField
              label={t('shell.signIn.email')}
              type="email"
              value={email}
              onChange={onEmail}
              autoFocus
            />
            <TextField
              label={t('shell.signIn.password')}
              type="password"
              value={password}
              onChange={onPassword}
              onSubmit={submit}
            />
            {onForgotPassword ? (
              <Button variant="ghost" size="sm" onPress={onForgotPassword} disabled={busy}>
                {t('shell.password.forgot')}
              </Button>
            ) : null}
            {onSignUp ? (
              <Button variant="ghost" size="sm" onPress={onSignUp} disabled={busy}>
                {t('shell.signUp.open')}
              </Button>
            ) : null}
          </>
        )}
      </Page>
    </AppFrame>
  );
}
