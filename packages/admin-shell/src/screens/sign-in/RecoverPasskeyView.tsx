// The way back in for an operator who lost every passkey, when passkeys are required: the password
// first, then a backup code (the code step), then a new passkey (AddPasskeyView). Views only.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { AuthCard } from './AuthCard.tsx';
import { formStyle, submit } from './form.ts';

export interface RecoverPasskeyViewProps {
  product: string;
  env: Environment;
  busy?: boolean;
  error?: string;
  /** Sign in with the password; the backup code comes next. */
  onContinue: (email: string, password: string) => void;
  onBack: () => void;
}

export function RecoverPasskeyView({
  product,
  env,
  busy = false,
  error,
  onContinue,
  onBack,
}: RecoverPasskeyViewProps) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const steps = ['step1', 'step2', 'step3'] as const;
  return (
    <AuthCard product={product} env={env} title={t('admin.passkey.recover.title')}>
      <form style={formStyle} onSubmit={submit(() => onContinue(email.trim(), password))}>
        <span style={bodyText}>{t('admin.passkey.recover.intro')}</span>
        <ol
          aria-label={t('admin.passkey.recover.steps')}
          style={{
            ...bodyText,
            margin: 0,
            paddingInlineStart: 'var(--space-5)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-1)',
          }}
        >
          {steps.map((s) => (
            <li key={s}>{t(`admin.passkey.recover.${s}`)}</li>
          ))}
        </ol>
        {error && <Banner tone="error">{error}</Banner>}
        <TextField
          label={t('admin.signIn.email')}
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="username"
          autoFocus
        />
        <TextField
          label={t('admin.signIn.password')}
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
        <Button type="submit" loading={busy} disabled={!email.trim() || !password} fullWidth>
          {t('admin.passkey.recover.continue')}
        </Button>
        <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
          {t('admin.passkey.recover.noCodes')}
        </span>
        <div>
          <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>
            {t('admin.passkey.recover.back')}
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}
