// Forgot password in the console, wired: email a code, then set a new password with it. The answer
// is the same for any address; a reset signs nobody in, and an operator still needs their
// authenticator after it. A new password found in known leaks is said as it's typed, as the
// product's mode says (`usePasswordLeak`).
import {
  getSignInOptions,
  PASSWORD_MIN_LENGTH,
  type SignInOptions,
} from '@buffcore/contracts/identity';
import { ApiCallError, type Client } from '@buffcore/sdk';
import { useEffect, useState } from 'react';
import type { Environment } from '../../components/EnvBadge.tsx';
import { ForgotPasswordView, type ResetError } from './ForgotPasswordView.tsx';
import { usePasswordLeak } from './use-leak.ts';

/** The shortest password the sign-in library takes (`minPasswordLength` in identity/auth.ts). */

/** The view's words for a refusal; a code that didn't work covers any other refusal of the code. */
function resetError(e: unknown): ResetError | undefined {
  if (!(e instanceof ApiCallError)) return undefined;
  if (e.status === 429) return 'tooMany';
  if (e.code === 'PASSWORD_TOO_SHORT') return 'tooShort';
  if (e.code === 'PASSWORD_LEAKED') return 'tooCommon';
  if (e.status === 400) return 'wrongCode';
  return undefined;
}

export interface ForgotPasswordProps {
  api: Client;
  product: string;
  env: Environment;
  onSignIn: () => void;
}

export function ForgotPassword({ api, product, env, onSignIn }: ForgotPasswordProps) {
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ResetError>();
  const [resent, setResent] = useState(false);
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<SignInOptions['leakedPasswords']>();
  const leak = usePasswordLeak(api, mode, step === 'code' ? password : '');

  // The mode, read once; unread, nothing is checked (the server still refuses in `refuse`).
  useEffect(() => {
    api.call(getSignInOptions, {}).then(
      (options) => setMode(options.leakedPasswords),
      () => {},
    );
  }, [api]);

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

  return (
    <ForgotPasswordView
      product={product}
      env={env}
      step={step}
      email={email}
      minLength={PASSWORD_MIN_LENGTH}
      busy={busy}
      {...(error ? { error } : {})}
      resent={resent}
      {...(leak ? { leak } : {})}
      onPassword={setPassword}
      onSend={(address) =>
        void run(async () => {
          await api.auth.requestPasswordReset(address);
          setEmail(address);
          if (step === 'code') setResent(true);
          else setStep('code');
        })
      }
      onSave={(code, password) => {
        if (password.length < PASSWORD_MIN_LENGTH) return setError('tooShort');
        void run(async () => {
          await api.auth.resetPassword(email, code, password);
          setStep('done');
        });
      }}
      onSignIn={onSignIn}
    />
  );
}
