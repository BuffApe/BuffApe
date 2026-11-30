// Sign-in: email and password, then the code from the authenticator app; or a passkey, beside the
// password or alone. Views only: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { AuthCard } from './AuthCard.tsx';
import { formStyle, submit } from './form.ts';
import { PasskeyProblem, type PasskeyState, PasskeyWaiting } from './PasskeyParts.tsx';

/** Signing in with a passkey (`signIn.operators.passkeys`): beside the password, or the only way. */
export interface PasskeySignIn {
  /** `offer`: the password stays below. `require`: the passkey alone, and the way back in. */
  mode: 'offer' | 'require';
  state: PasskeyState;
  /** Opens the browser's prompt: "Sign in with a passkey", or "Try again". */
  onStart: () => void;
  /** Stops waiting for the prompt. */
  onCancel: () => void;
  /** "Lost your passkey?" (`require` only): opens the way back in (RecoverPasskeyView). */
  onLost?: () => void;
}

export interface SignInViewProps {
  product: string;
  env: Environment;
  /** `code`: two-step sign-in is on, so the authenticator's code comes next. */
  step: 'password' | 'code';
  busy?: boolean;
  error?: string;
  onSignIn: (email: string, password: string) => void;
  onVerify: (code: string, backup: boolean) => void;
  onBack: () => void;
  /** "Forgot your password?": opens the reset (ForgotPasswordView). */
  onForgot?: () => void;
  /** Present when the product lets operators sign in with a passkey. */
  passkey?: PasskeySignIn;
  /** Back in with a backup code after losing a passkey: the code step opens on backup codes. */
  recovering?: boolean;
  /**
   * With `require`: start on the password route for an operator with no passkey yet (the server
   * lets that route through only for them). It goes on to two-step sign-in, then adding a passkey.
   */
  withPassword?: boolean;
}

export function SignInView({
  product,
  env,
  step,
  busy = false,
  error,
  onSignIn,
  onVerify,
  onBack,
  onForgot,
  passkey,
  recovering = false,
  withPassword: startWithPassword = false,
}: SignInViewProps) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(recovering);
  const [viaPassword, setViaPassword] = useState(startWithPassword);

  if (step === 'code') {
    return (
      <AuthCard product={product} env={env} title={t('admin.signIn.codeTitle')}>
        <form style={formStyle} onSubmit={submit(() => onVerify(code.trim(), backup))}>
          <span style={bodyText}>
            {backup ? t('admin.signIn.backupHelp') : t('admin.signIn.codeHelp', { product })}
          </span>
          {error && <Banner tone="error">{error}</Banner>}
          <TextField
            label={backup ? t('admin.signIn.backupCode') : t('admin.signIn.code')}
            value={code}
            onChange={setCode}
            autoComplete="one-time-code"
            inputMode={backup ? 'text' : 'numeric'}
            mono
            autoFocus
          />
          <Button type="submit" loading={busy} disabled={!code.trim()} fullWidth>
            {t('admin.signIn.verify')}
          </Button>
          <div
            style={{
              display: 'flex',
              gap: 'var(--space-2)',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
            }}
          >
            <Button variant="ghost" size="sm" onClick={() => setBackup(!backup)}>
              {backup ? t('admin.signIn.useApp') : t('admin.signIn.useBackup')}
            </Button>
            <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>
              {t('admin.signIn.back')}
            </Button>
          </div>
        </form>
      </AuthCard>
    );
  }

  const title = t('admin.signIn.title');
  if (passkey?.state === 'waiting') {
    return (
      <AuthCard product={product} env={env} title={title}>
        <PasskeyWaiting onCancel={passkey.onCancel} />
      </AuthCard>
    );
  }
  const required = passkey?.mode === 'require';
  // The passkey alone, unless the operator chose the password route for a first passkey.
  const only = required && !viaPassword;
  return (
    <AuthCard product={product} env={env} title={title}>
      {passkey && !(required && viaPassword) && (
        <div style={formStyle}>
          {only && <span style={bodyText}>{t('admin.passkey.requiredHelp', { product })}</span>}
          {(passkey.state === 'cancelled' || passkey.state === 'failed') && (
            <PasskeyProblem state={passkey.state} product={product} mode={passkey.mode} />
          )}
          <Button
            variant={only ? 'primary' : 'secondary'}
            icon="key-round"
            fullWidth
            onClick={passkey.onStart}
          >
            {passkey.state === 'idle' ? t('admin.passkey.signIn') : t('admin.passkey.tryAgain')}
          </Button>
          {only && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
              {passkey.onLost && (
                <Button variant="ghost" size="sm" onClick={passkey.onLost}>
                  {t('admin.passkey.lost')}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setViaPassword(true)}>
                {t('admin.passkey.first')}
              </Button>
            </div>
          )}
          {!only && <Divider>{t('admin.passkey.or')}</Divider>}
        </div>
      )}
      {!only && (
        <form style={formStyle} onSubmit={submit(() => onSignIn(email.trim(), password))}>
          {required && <span style={bodyText}>{t('admin.passkey.firstHelp')}</span>}
          {error && <Banner tone="error">{error}</Banner>}
          <TextField
            label={t('admin.signIn.email')}
            type="email"
            value={email}
            onChange={setEmail}
            autoComplete="username"
            autoFocus={!passkey || required}
          />
          <TextField
            label={t('admin.signIn.password')}
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
          <Button type="submit" loading={busy} disabled={!email.trim() || !password} fullWidth>
            {t('admin.signIn.submit')}
          </Button>
          {onForgot && (
            <div>
              <Button variant="ghost" size="sm" onClick={onForgot} disabled={busy}>
                {t('admin.signIn.forgot')}
              </Button>
            </div>
          )}
          {required && (
            <div>
              <Button variant="ghost" size="sm" onClick={() => setViaPassword(false)}>
                {t('admin.passkey.firstBack')}
              </Button>
            </div>
          )}
        </form>
      )}
    </AuthCard>
  );
}

const rule = {
  flex: 1,
  margin: 0,
  border: 0,
  borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
} as const;

/** A hairline with a few words on it: the way between two ways in. */
function Divider({ children }: { children: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
      <hr style={rule} />
      <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>{children}</span>
      <hr style={rule} />
    </div>
  );
}
