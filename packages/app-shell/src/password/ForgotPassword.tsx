import { getSignInOptions, PASSWORD_MIN_LENGTH } from '@buffcore/contracts/identity';
import { ApiCallError } from '@buffcore/sdk';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useShell } from '../context.ts';
import { type ForgotPasswordError, ForgotPasswordView } from './ForgotPasswordView.tsx';
import { usePasswordLeak } from './use-leak.ts';

type Step = 'email' | 'code' | 'done';

/** What went wrong, in the view's words; anything that isn't the server's answer is offline. */
function resetError(e: unknown): ForgotPasswordError {
  if (!(e instanceof ApiCallError)) return 'offline';
  if (e.status === 429) return 'tooMany';
  if (e.code === 'PASSWORD_TOO_SHORT') return 'tooShort';
  if (e.code === 'PASSWORD_LEAKED') return 'tooCommon';
  if (e.status === 400) return 'wrongCode';
  return 'offline';
}

/**
 * Forgot password, wired: email a code (`api.auth.requestPasswordReset`), then set a new password
 * with it (`api.auth.resetPassword`). The answer is the same for any address. A reset signs nobody
 * in, so `onSignIn` goes back to sign-in. A new password found in known leaks is said as it's
 * typed, as the product's mode says (`usePasswordLeak`).
 */
export function ForgotPassword({
  initialEmail = '',
  onSignIn,
}: {
  initialEmail?: string;
  onSignIn: () => void;
}) {
  const { api } = useShell();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ForgotPasswordError>();
  const [resent, setResent] = useState(false);
  const options = useRoute(api, getSignInOptions, {});
  const leak = usePasswordLeak(api, options.data?.leakedPasswords, step === 'code' ? password : '');

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    setResent(false);
    try {
      await work();
    } catch (e) {
      setError(resetError(e));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      await api.auth.requestPasswordReset(email.trim());
      if (step === 'code') setResent(true);
      else setStep('code');
    });

  const save = () => {
    if (password.length < PASSWORD_MIN_LENGTH) return setError('tooShort');
    return run(async () => {
      await api.auth.resetPassword(email.trim(), code.trim(), password);
      setPassword('');
      setStep('done');
    });
  };

  return (
    <ForgotPasswordView
      step={step}
      email={email}
      code={code}
      password={password}
      minLength={PASSWORD_MIN_LENGTH}
      onEmail={setEmail}
      onCode={setCode}
      onPassword={setPassword}
      onSend={() => void send()}
      onSave={() => void save()}
      onSignIn={onSignIn}
      busy={busy}
      {...(error ? { error } : {})}
      resent={resent}
      {...(leak ? { leak } : {})}
    />
  );
}
