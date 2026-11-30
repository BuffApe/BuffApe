import { PASSWORD_MIN_LENGTH, signUp } from '@buffcore/contracts/identity';
import { useLocale } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { usePasswordLeak } from '../password/use-leak.ts';
import { useBotCheck } from './bot-check';
import { type SignUpError, SignUpView, type SignUpViewProps } from './SignUpView.tsx';
import { useProviders } from './use-providers.ts';

const WRONG_CODE = ['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS'];

/** What went wrong, in the view's words; anything that isn't the server's answer is offline. */
function signUpError(e: unknown): SignUpError {
  if (!(e instanceof ApiCallError) || e.status >= 500) return 'offline';
  if (e.status === 429) return 'tooMany';
  if (e.code === 'password_leaked') return 'tooCommon';
  if (e.code === 'bot_check_failed') return 'botCheck';
  if (WRONG_CODE.includes(e.code)) return 'wrongCode';
  // The form checks the rest first: what the server refuses is the email.
  if (e.code === 'validation_failed' || e.code === 'INVALID_EMAIL') return 'badEmail';
  return 'offline';
}

/**
 * Sign-up, wired: Apple and Google when on; or a name, email and password, sent with the bot
 * check's answer (`POST /v1/sign-up`); then the emailed code confirms the address
 * (`api.auth.verifyEmail`) and signs the person in with their password; then done, or the
 * product's own first screen (`welcome`), which opens the app. An address that already has an
 * account sees the same steps: its email says to sign in instead, and no code it types works.
 */
export function SignUp({ onBack }: { onBack: () => void }) {
  const { api, tokens, queryClient, welcome: Welcome } = useShell();
  const { locale } = useLocale();
  const providers = useProviders();
  const bot = useBotCheck(providers.botCheck, api.baseUrl);
  const [step, setStep] = useState<SignUpViewProps['step']>('form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SignUpError>();
  const [resent, setResent] = useState(false);
  const [token, setToken] = useState<string>();
  const leak = usePasswordLeak(api, providers.leakedPasswords, step === 'form' ? password : '');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    setResent(false);
    try {
      await work();
    } catch (e) {
      setError(signUpError(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (password.length < PASSWORD_MIN_LENGTH) return setError('tooShort');
    return run(async () => {
      const check = await bot.answer();
      const body = { name: name.trim(), email: email.trim(), password, locale };
      await api.call(signUp, { body: check ? { ...body, check } : body });
      setCode('');
      setStep('code');
    });
  };

  const confirm = () =>
    run(async () => {
      await api.auth.verifyEmail(email.trim(), code.trim());
      const signedIn = await api.auth.signIn(email.trim(), password);
      setToken(signedIn.token);
      setPassword('');
      setStep('done');
    });

  /** Into the app: the person is signed in already, so `me` reads them now. */
  const start = async () => {
    if (token) await tokens.set(token);
    await queryClient.resetQueries();
  };

  if (step === 'done' && Welcome) return <Welcome name={name.trim()} onDone={() => void start()} />;
  return (
    <>
      <SignUpView
        step={step}
        name={name}
        email={email}
        password={password}
        code={code}
        minLength={PASSWORD_MIN_LENGTH}
        onName={setName}
        onEmail={setEmail}
        onPassword={setPassword}
        onCode={setCode}
        onSubmit={() => void submit()}
        onConfirm={() => void confirm()}
        onResend={() =>
          void run(async () => {
            await api.auth.sendEmailCode(email.trim());
            setResent(true);
          })
        }
        onStart={() => void start()}
        onBack={
          step === 'code'
            ? () => {
                setStep('form');
                setError(undefined);
              }
            : onBack
        }
        providers={providers.providers}
        onProvider={(provider) => void providers.start(provider)}
        busy={busy}
        resent={resent}
        {...(leak ? { leak } : {})}
        {...(error ? { error } : providers.failed ? { error: 'providerFailed' as const } : {})}
      />
      {step === 'form' ? bot.element : null}
    </>
  );
}
