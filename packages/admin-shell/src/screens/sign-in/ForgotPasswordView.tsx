// Forgot password in the console: the email, then the emailed code with a new password, then
// done. The words never say whether an address has an account; an operator still needs their
// authenticator to sign in afterwards. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { AuthCard } from './AuthCard.tsx';
import { formStyle, submit } from './form.ts';

/**
 * Why the last step didn't work. `wrongCode` also covers a code out of time or tries; `tooCommon`
 * is a new password found in known leaks.
 */
export type ResetError = 'wrongCode' | 'tooMany' | 'tooShort' | 'tooCommon';

export interface ForgotPasswordViewProps {
  product: string;
  env: Environment;
  /** `email`: ask for a code. `code`: the code and the new password. `done`: changed. */
  step: 'email' | 'code' | 'done';
  /** The address the code went to (on `code`). */
  email?: string;
  /** What is already typed on `code` (a scene shows it; the screen starts empty). */
  code?: string;
  password?: string;
  /** The product's shortest password (the sign-in library's `minPasswordLength`). */
  minLength: number;
  busy?: boolean;
  error?: ResetError;
  /** A new code went out. */
  resent?: boolean;
  /** The new password has shown up in known leaks: `refuse` keeps Save off; `warn` only says so. */
  leak?: 'refuse' | 'warn';
  /** Email a code (`POST /v1/auth/email-otp/request-password-reset`). */
  onSend: (email: string) => void;
  /** Set the new password (`POST /v1/auth/email-otp/reset-password`). */
  onSave: (code: string, password: string) => void;
  /** Back to sign-in. */
  onSignIn: () => void;
  /** The new password as it's typed (for the leak check). */
  onPassword?: (password: string) => void;
}

export function ForgotPasswordView(props: ForgotPasswordViewProps) {
  const { product, env, step, minLength, busy = false, error, resent, leak } = props;
  const t = useT();
  const [email, setEmail] = useState(props.email ?? '');
  const [code, setCode] = useState(props.code ?? '');
  const [password, setPassword] = useState(props.password ?? '');
  const banner = error ? (
    <Banner tone="error">{t(`admin.signIn.reset.errors.${error}`, { min: minLength })}</Banner>
  ) : resent ? (
    <Banner tone="success">{t('admin.signIn.reset.resent')}</Banner>
  ) : null;
  const back = (
    <Button variant="ghost" size="sm" icon="arrow-left" onClick={props.onSignIn}>
      {t('admin.signIn.reset.back')}
    </Button>
  );

  if (step === 'done') {
    return (
      <AuthCard product={product} env={env} title={t('admin.signIn.reset.doneTitle')}>
        <span style={bodyText}>{t('admin.signIn.reset.done')}</span>
        <Button onClick={props.onSignIn} fullWidth>
          {t('admin.signIn.reset.signIn')}
        </Button>
      </AuthCard>
    );
  }

  if (step === 'code') {
    return (
      <AuthCard product={product} env={env} title={t('admin.signIn.reset.title')}>
        <form style={formStyle} onSubmit={submit(() => props.onSave(code.trim(), password))}>
          <span style={bodyText}>
            {t('admin.signIn.reset.codeHelp', { email: props.email ?? email })}
          </span>
          {banner}
          <TextField
            label={t('admin.signIn.reset.code')}
            value={code}
            onChange={setCode}
            autoComplete="one-time-code"
            inputMode="numeric"
            mono
            autoFocus
          />
          <TextField
            label={t('admin.signIn.reset.newPassword')}
            // A leaked password's words take the rule's place: `refuse` as an error, `warn` as help.
            help={t(
              leak === 'warn'
                ? 'admin.signIn.reset.leakWarn'
                : 'admin.signIn.reset.newPasswordHelp',
              { min: minLength },
            )}
            error={leak === 'refuse' && t('admin.signIn.reset.errors.tooCommon')}
            type="password"
            value={password}
            onChange={(value) => {
              setPassword(value);
              props.onPassword?.(value);
            }}
            autoComplete="new-password"
          />
          <Button
            type="submit"
            loading={busy}
            disabled={!code.trim() || !password || leak === 'refuse'}
            fullWidth
          >
            {t('admin.signIn.reset.save')}
          </Button>
          <div
            style={{
              display: 'flex',
              gap: 'var(--space-2)',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
            }}
          >
            <Button
              variant="ghost"
              size="sm"
              onClick={() => props.onSend(props.email ?? email)}
              disabled={busy}
            >
              {t('admin.signIn.reset.resend')}
            </Button>
            {back}
          </div>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard product={product} env={env} title={t('admin.signIn.reset.title')}>
      <form style={formStyle} onSubmit={submit(() => props.onSend(email.trim()))}>
        <span style={bodyText}>{t('admin.signIn.reset.emailHelp')}</span>
        {banner}
        <TextField
          label={t('admin.signIn.email')}
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="username"
          autoFocus
        />
        <Button type="submit" loading={busy} disabled={!email.trim()} fullWidth>
          {t('admin.signIn.reset.send')}
        </Button>
        <div>{back}</div>
      </form>
    </AuthCard>
  );
}
