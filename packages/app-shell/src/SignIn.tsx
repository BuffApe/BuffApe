import { PASSWORD_LOCK_MINUTES } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useState } from 'react';
import { useShell } from './context.ts';
import { errorText } from './messages.ts';
import { ForgotPassword } from './password/ForgotPassword.tsx';
import { SignInView, type SignInViewProps } from './SignInView.tsx';
import type { SignInProvider } from './signup/ProviderButtons.tsx';
import { SignUp } from './signup/SignUp.tsx';
import { useProviders } from './signup/use-providers.ts';

const isCode = (error: unknown, code: string) =>
  error instanceof ApiCallError && error.code === code;

/**
 * Sign-in with email and password. An unconfirmed email gets a code first; after the code,
 * sign-in runs again with the same password. Products that offer `email-code` also let the
 * person sign in with an emailed code instead, and anyone reset a forgotten password. `onBack`
 * leaves sign-in from its first step; `onSignedIn` runs once someone is signed in (e.g. a fresh
 * sign-in before changing a PIN). `withSignUp`: the way in, which also offers sign-up, and Apple
 * and Google while the Owner has them on. Too many wrong passwords pause password sign-in for a
 * while; a reset works at once.
 */
export function SignIn({
  onBack,
  onSignedIn,
  withSignUp = false,
}: {
  onBack?: () => void;
  onSignedIn?: () => void;
  withSignUp?: boolean;
}) {
  const t = useT();
  const { api, tokens, queryClient, signInMethods } = useShell();
  const providers = useProviders();
  const [step, setStep] = useState<SignInViewProps['step']>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [locked, setLocked] = useState<{ minutes: number }>();
  const [away, setAway] = useState<'forgot' | 'sign-up'>();

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await work();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const signedIn = async (token: string | undefined) => {
    if (token) await tokens.set(token);
    await queryClient.resetQueries();
    onSignedIn?.();
  };

  const signIn = async () => {
    try {
      const result = await api.auth.signIn(email.trim(), password);
      if (result.twoFactorRedirect) {
        setError(t('shell.signIn.twoFactor'));
        return;
      }
      await signedIn(result.token);
    } catch (e) {
      if (isCode(e, 'PASSWORD_LOCKED')) {
        const minutes = Number((e as ApiCallError).details?.minutes);
        setLocked({ minutes: minutes > 0 ? minutes : PASSWORD_LOCK_MINUTES });
        return;
      }
      if (!isCode(e, 'EMAIL_NOT_VERIFIED')) throw e;
      await api.auth.sendEmailCode(email.trim());
      setCode('');
      setStep('code');
    }
  };

  const sendCode = () =>
    step === 'sign-in-code'
      ? api.auth.sendSignInCode(email.trim())
      : api.auth.sendEmailCode(email.trim());

  const back = () => {
    setAway(undefined);
    setLocked(undefined);
  };
  if (away === 'forgot') return <ForgotPassword initialEmail={email.trim()} onSignIn={back} />;
  if (away === 'sign-up') return <SignUp onBack={back} />;
  const failed = withSignUp && providers.failed ? t('shell.providers.failed') : undefined;

  return (
    <SignInView
      step={step}
      email={email}
      password={password}
      code={code}
      onEmail={(value) => {
        setEmail(value);
        setLocked(undefined);
      }}
      onPassword={setPassword}
      onCode={setCode}
      busy={busy}
      error={error ?? failed}
      {...(locked ? { locked } : {})}
      notice={notice}
      onSubmit={() =>
        run(async () => {
          if (step === 'sign-in-code') {
            await signedIn((await api.auth.signInWithCode(email.trim(), code.trim())).token);
            return;
          }
          if (step === 'code') await api.auth.verifyEmail(email.trim(), code.trim());
          await signIn();
        })
      }
      onResend={() =>
        run(async () => {
          await sendCode();
          setNotice(t('shell.signIn.codeSent'));
        })
      }
      onBack={() => {
        setStep('password');
        setError(undefined);
        setNotice(undefined);
      }}
      onForgotPassword={() => {
        setError(undefined);
        setNotice(undefined);
        setAway('forgot');
      }}
      {...(onBack ? { onLeave: onBack } : {})}
      {...(withSignUp
        ? {
            onSignUp: () => setAway('sign-up'),
            providers: providers.providers,
            onProvider: (provider: SignInProvider) => void run(() => providers.start(provider)),
          }
        : {})}
      {...(signInMethods.includes('email-code')
        ? {
            onEmailCode: () =>
              run(async () => {
                await api.auth.sendSignInCode(email.trim());
                setCode('');
                setStep('sign-in-code');
              }),
          }
        : {})}
    />
  );
}
