// The sign-in container: the password and two-step code, a passkey beside them or in their place
// (`signIn.operators.passkeys`), the reset of a forgotten password, and the way back in after
// losing every passkey (the password, a backup code, then a new passkey).
import { signInSettings } from '@buffcore/config';
import type { Client } from '@buffcore/sdk';
import { useState } from 'react';
import type { ProductInfo } from '../../admin-context.ts';
import type { Environment } from '../../components/EnvBadge.tsx';
import { ForgotPassword } from './ForgotPassword.tsx';
import { signInWithPasskey, usePasskeyPrompt } from './passkey-prompt.ts';
import { RecoverPasskeyView } from './RecoverPasskeyView.tsx';
import { SignInView } from './SignInView.tsx';
import { useStep } from './steps.ts';

export interface SignInScreenProps {
  api: Client;
  product: ProductInfo;
  environment: Environment;
  onSignedIn: () => Promise<unknown>;
}

export function SignInScreen({ api, product, environment, onSignedIn }: SignInScreenProps) {
  const mode = signInSettings(product).operators.passkeys;
  const [step, setStep] = useState<'password' | 'code' | 'forgot' | 'recover'>('password');
  // Back in after losing every passkey: the code step opens on backup codes.
  const [recovering, setRecovering] = useState(false);
  const s = useStep();
  const prompt = usePasskeyPrompt();
  const go = (next: typeof step) => {
    s.clear();
    setStep(next);
  };
  const toPassword = () => {
    setRecovering(false);
    go('password');
  };
  const signIn = (email: string, password: string) =>
    s.run(async () => {
      const result = await api.auth.signIn(email, password);
      if (result.twoFactorRedirect) setStep('code');
      else await onSignedIn();
    });
  const view = { product: product.displayName?.trim() || product.name, env: environment };

  if (step === 'forgot') return <ForgotPassword api={api} {...view} onSignIn={toPassword} />;
  if (step === 'recover') {
    return (
      <RecoverPasskeyView
        {...view}
        busy={s.busy}
        {...(s.error ? { error: s.error } : {})}
        onContinue={(email, password) => {
          setRecovering(true);
          void signIn(email, password);
        }}
        onBack={toPassword}
      />
    );
  }
  return (
    <SignInView
      {...view}
      step={step}
      busy={s.busy}
      {...(s.error ? { error: s.error } : {})}
      recovering={recovering}
      onSignIn={signIn}
      onVerify={(code, backup) =>
        s.run(async () => {
          if (backup) await api.auth.verifyBackupCode(code);
          else await api.auth.verifyTotp(code);
          await onSignedIn();
        })
      }
      onBack={toPassword}
      onForgot={() => go('forgot')}
      passkey={{
        mode,
        state: prompt.state,
        onStart: () =>
          void prompt
            .run((signal) => signInWithPasskey(api, signal))
            .then((ok) => ok && onSignedIn()),
        onCancel: prompt.cancel,
        ...(mode === 'require' ? { onLost: () => go('recover') } : {}),
      }}
    />
  );
}
