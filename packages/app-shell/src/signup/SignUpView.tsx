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
import { ProviderButtons, type SignInProvider } from './ProviderButtons.tsx';

/**
 * Why the last step didn't work. `tooShort` and `tooCommon` are a weak password (`tooCommon`: one
 * found in known leaks). `wrongCode` also covers a code out of time or tries. `botCheck`: the
 * bot check didn't pass; `providerFailed`: Apple or Google came back without signing in. An address that
 * already has an account is never an error: every address gets the same screens
 * (IDENTITY_ACCESS.md), and that address's email says to sign in or reset the password.
 */
export type SignUpError =
  | 'badEmail'
  | 'tooShort'
  | 'tooCommon'
  | 'wrongCode'
  | 'tooMany'
  | 'botCheck'
  | 'providerFailed'
  | 'offline';

export interface SignUpViewProps {
  /** `form`: the details. `code`: the emailed code that confirms the email. `done`: ready. */
  step: 'form' | 'code' | 'done';
  name: string;
  email: string;
  password: string;
  code: string;
  /** The shortest password the server takes, shown as the rule. */
  minLength: number;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  onCode: (value: string) => void;
  /** Create the account: the server emails a code to confirm the address. */
  onSubmit: () => void;
  /** Confirm the address with the code. */
  onConfirm: () => void;
  onResend: () => void;
  /**
   * On `done`: open the app. The shell shows the product's first screen here when it gives one
   * (a slot); this step is the default when it doesn't.
   */
  onStart: () => void;
  /** From the code, back to the form; from the form, back to sign-in. */
  onBack: () => void;
  /** Apple and Google, when the Owner turned them on: they sign up and sign in alike. */
  providers?: readonly SignInProvider[];
  onProvider?: (provider: SignInProvider) => void;
  /** The product's terms and privacy policy; creating the account accepts them (recorded). */
  onTerms?: () => void;
  onPrivacy?: () => void;
  busy?: boolean;
  error?: SignUpError;
  /** A new code went out. */
  resent?: boolean;
  /**
   * The password typed has shown up in known leaks: `refuse` keeps the button off until another
   * is typed; `warn` only says so. Absent: not found, or not checked.
   */
  leak?: 'refuse' | 'warn';
}

const TITLES = {
  form: 'shell.signUp.title',
  code: 'shell.signUp.codeTitle',
  done: 'shell.signUp.doneTitle',
} as const;
const ACTIONS = {
  form: 'shell.signUp.submit',
  code: 'shell.signUp.confirm',
  done: 'shell.signUp.start',
} as const;

function isReady(p: SignUpViewProps): boolean {
  if (p.step === 'code') return p.code.trim().length > 0;
  if (p.step === 'done') return true;
  return (
    p.name.trim().length > 0 &&
    p.email.trim().length > 0 &&
    p.password.length > 0 &&
    p.leak !== 'refuse'
  );
}

/**
 * Sign-up, as a view: Apple and Google when on, or a name, email and password (the rule shown);
 * then the emailed code that confirms the address; then done. Every error is a banner at the top,
 * in words that say what to do.
 */
export function SignUpView(props: SignUpViewProps) {
  const { step, busy = false, error, resent } = props;
  const t = useT();
  const textDir = useTextDir();
  const ready = isReady(props);
  const primary = { form: props.onSubmit, code: props.onConfirm, done: props.onStart }[step];
  const submit = () => {
    if (ready && !busy) primary();
  };
  const back = <IconButton icon="arrow-left" label={t('shell.back')} onPress={props.onBack} />;
  return (
    <AppFrame
      topBar={<TopBar title={t(TITLES[step])} leading={step === 'done' ? null : back} />}
      actionBar={
        <ActionBar
          secondary={
            step === 'code' ? (
              <Button variant="ghost" onPress={props.onResend} disabled={busy}>
                {t('shell.signUp.resend')}
              </Button>
            ) : null
          }
          primary={
            <Button onPress={submit} loading={busy} disabled={!ready}>
              {t(ACTIONS[step])}
            </Button>
          }
        />
      }
    >
      <Page width="narrow" align={step === 'form' ? 'top' : 'center'}>
        {error ? (
          <Banner tone="attention">
            {error === 'offline'
              ? t('shell.offline')
              : t(`shell.signUp.${error}`, { min: props.minLength })}
          </Banner>
        ) : null}
        {resent && !error ? <Banner tone="success">{t('shell.signUp.resent')}</Banner> : null}
        {step === 'form' ? <Form {...props} onSubmit={submit} /> : null}
        {step === 'code' ? (
          <>
            <Text {...textDir}>{t('shell.signUp.codeIntro', { email: props.email.trim() })}</Text>
            <TextField
              label={t('shell.signUp.code')}
              type="code"
              value={props.code}
              onChange={props.onCode}
              onSubmit={submit}
              autoFocus
            />
            <Text variant="body-sm" color="text-muted" {...textDir}>
              {t('shell.signUp.codeAlready')}
            </Text>
          </>
        ) : null}
        {step === 'done' ? (
          <>
            <Text {...textDir} variant="heading-1">
              {t('shell.signUp.doneHeading', { name: props.name.trim() })}
            </Text>
            <Text {...textDir}>{t('shell.signUp.done')}</Text>
          </>
        ) : null}
      </Page>
    </AppFrame>
  );
}

/**
 * The line under a new password: the length rule, or a leaked password's words in its place,
 * `refuse` as an error and `warn` as plain help (the button still works).
 */
export function passwordNote(
  t: ReturnType<typeof useT>,
  leak: 'refuse' | 'warn' | undefined,
  rule: string,
): { help: string; error?: string } {
  if (leak === 'refuse') return { help: rule, error: t('shell.password.tooCommon') };
  return { help: leak === 'warn' ? t('shell.password.leakWarn') : rule };
}

/** The form: the providers first, then the details. */
function Form(props: SignUpViewProps) {
  const t = useT();
  const textDir = useTextDir();
  return (
    <>
      {props.providers && props.onProvider ? (
        <ProviderButtons
          providers={props.providers}
          onProvider={props.onProvider}
          busy={props.busy ?? false}
        />
      ) : null}
      <TextField label={t('shell.signUp.name')} value={props.name} onChange={props.onName} />
      <TextField
        label={t('shell.signUp.email')}
        type="email"
        value={props.email}
        onChange={props.onEmail}
      />
      <TextField
        label={t('shell.signUp.password')}
        {...passwordNote(t, props.leak, t('shell.signUp.passwordHelp', { min: props.minLength }))}
        type="new-password"
        value={props.password}
        onChange={props.onPassword}
        onSubmit={props.onSubmit}
      />
      {props.onTerms && props.onPrivacy ? (
        <>
          <Text variant="body-sm" color="text-muted" {...textDir}>
            {t('shell.signUp.terms')}
          </Text>
          <Button variant="ghost" size="sm" onPress={props.onTerms}>
            {t('shell.signUp.readTerms')}
          </Button>
          <Button variant="ghost" size="sm" onPress={props.onPrivacy}>
            {t('shell.signUp.readPrivacy')}
          </Button>
        </>
      ) : null}
    </>
  );
}
