// First-time two-step setup: password, then scan, save the backup codes, and verify a code.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { CopyButton } from '../../components/CopyButton.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import { TextField } from '../../components/TextField.tsx';
import { AuthCard } from './AuthCard.tsx';
import { formStyle, submit } from './form.ts';

export interface TwoFactorSetupViewProps {
  product: string;
  env: Environment;
  /** `password` to start; `scan` once the secret exists. */
  step: 'password' | 'scan';
  /** The QR code as an image (data URL) for the `otpauth://` URI. */
  qr?: string;
  /** The same secret as text, for apps that can't scan. */
  secret?: string;
  /** Shown once. */
  backupCodes?: readonly string[];
  busy?: boolean;
  error?: string;
  onStart: (password: string) => void;
  onVerify: (code: string) => void;
  onSignOut: () => void;
}

/** First-time two-step setup: password, then scan, save the backup codes, and verify a code. */
export function TwoFactorSetupView({
  product,
  env,
  step,
  qr,
  secret,
  backupCodes = [],
  busy = false,
  error,
  onStart,
  onVerify,
  onSignOut,
}: TwoFactorSetupViewProps) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const signOut = (
    <Button variant="ghost" size="sm" icon="log-out" onClick={onSignOut}>
      {t('admin.common.signOut')}
    </Button>
  );

  if (step === 'password') {
    return (
      <AuthCard product={product} env={env} title={t('admin.setup.title')}>
        <form style={formStyle} onSubmit={submit(() => onStart(password))}>
          <span style={bodyText}>{t('admin.setup.intro')}</span>
          {error && <Banner tone="error">{error}</Banner>}
          <TextField
            label={t('admin.signIn.password')}
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            autoFocus
          />
          <Button type="submit" loading={busy} disabled={!password} fullWidth>
            {t('admin.setup.start')}
          </Button>
          <div>{signOut}</div>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard product={product} env={env} title={t('admin.setup.scanTitle')}>
      <form style={formStyle} onSubmit={submit(() => onVerify(code.trim()))}>
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-5)',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
          }}
        >
          {qr && (
            // QR codes need dark on light to scan, in every mode.
            <img
              src={qr}
              alt={t('admin.setup.qrAlt')}
              width={176}
              height={176}
              style={{
                borderRadius: 'var(--radius-control)',
                border: 'var(--border-width-hairline) solid var(--border-default)',
              }}
            />
          )}
          <div
            style={{
              flex: '1 1 12rem',
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-2)',
              minWidth: 0,
            }}
          >
            <span style={captionText}>{t('admin.setup.secretHelp')}</span>
            <code
              style={{
                ...monoText,
                fontSize: 'var(--font-size-body-sm)',
                color: 'var(--text-strong)',
                overflowWrap: 'anywhere',
              }}
            >
              {secret}
            </code>
          </div>
        </div>
        <section style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <strong style={{ color: 'var(--text-strong)', fontSize: 'var(--font-size-body-sm)' }}>
            {t('admin.setup.backupTitle')}
          </strong>
          <span style={{ ...bodyText, color: 'var(--text-muted)' }}>
            {t('admin.setup.backupHelp')}
          </span>
          <ul
            aria-label={t('admin.setup.backupTitle')}
            style={{
              margin: 0,
              padding: 'var(--space-3)',
              listStyle: 'none',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(8rem, 1fr))',
              gap: 'var(--space-1) var(--space-3)',
              background: 'var(--surface-sunken)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            {backupCodes.map((c) => (
              <li
                key={c}
                style={{
                  ...monoText,
                  fontSize: 'var(--font-size-body-sm)',
                  color: 'var(--text-strong)',
                }}
              >
                {c}
              </li>
            ))}
          </ul>
          <div>
            <CopyButton
              text={backupCodes.join('\n')}
              label={t('admin.setup.copyCodes')}
              copiedLabel={t('admin.common.copied')}
            />
          </div>
        </section>
        {error && <Banner tone="error">{error}</Banner>}
        <TextField
          label={t('admin.signIn.code')}
          help={t('admin.setup.verifyHelp')}
          value={code}
          onChange={setCode}
          autoComplete="one-time-code"
          inputMode="numeric"
          mono
        />
        <Button type="submit" loading={busy} disabled={!code.trim()} fullWidth>
          {t('admin.setup.verify')}
        </Button>
        <div>{signOut}</div>
      </form>
    </AuthCard>
  );
}
