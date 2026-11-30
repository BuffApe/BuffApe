// The OAuth consent page: after signing in with password and authenticator, the operator allows a
// registered MCP client to act as them, or denies it. It says what the client can and can't do,
// how long access lasts, where it goes back to, and how to revoke it. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import type { Environment } from '../../components/EnvBadge.tsx';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import { useFormat, useRoleLabel } from '../../hooks.ts';
import { AuthCard } from './AuthCard.tsx';

export interface OAuthConsentViewProps {
  product: string;
  env: Environment;
  /** The registered client asking; null when the link names no client that may sign in. */
  client: { name: string; redirectHost: string } | null;
  /** Who is signed in. */
  person: { name: string; email: string; roles: readonly string[] };
  busy?: 'allow' | 'deny';
  error?: string;
  onAllow: () => void;
  onDeny: () => void;
  /** Sign out, to allow it as someone else; or, for a broken link, back to the console. */
  onSignOut: () => void;
  onConsole: () => void;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const list = {
  ...bodyText,
  margin: 0,
  paddingInlineStart: 'var(--space-5)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-2)',
} as const;
const row = { display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' } as const;

export function OAuthConsentView({
  product,
  env,
  client,
  person,
  busy,
  error,
  onAllow,
  onDeny,
  onSignOut,
  onConsole,
}: OAuthConsentViewProps) {
  const t = useT();
  const f = useFormat();
  const role = useRoleLabel();
  if (!client) {
    return (
      <AuthCard product={product} env={env} title={t('admin.consent.brokenTitle')}>
        <span style={bodyText}>{t('admin.consent.brokenBody')}</span>
        <Button variant="secondary" icon="arrow-left" onClick={onConsole}>
          {t('admin.consent.console')}
        </Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      product={product}
      env={env}
      title={t('admin.consent.title', { client: client.name, product })}
    >
      <span style={bodyText}>
        {t('admin.consent.as', {
          name: person.name,
          email: person.email,
          roles: f.list(person.roles.map(role)),
        })}
      </span>
      <ul style={list}>
        <li>{t('admin.consent.reads')}</li>
        <li>{t('admin.consent.actions')}</li>
        <li>{t('admin.consent.never')}</li>
        <li>{t('admin.consent.lasts')}</li>
      </ul>
      {error && <Banner tone="error">{error}</Banner>}
      <span style={caption}>
        {t('admin.consent.returns')}{' '}
        <span translate="no" style={{ ...monoText, color: 'var(--text-strong)' }}>
          {client.redirectHost}
        </span>
      </span>
      <div style={{ ...row, justifyContent: 'flex-end' }}>
        <Button variant="secondary" onClick={onDeny} loading={busy === 'deny'} disabled={!!busy}>
          {t('admin.consent.deny')}
        </Button>
        <Button onClick={onAllow} loading={busy === 'allow'} disabled={!!busy}>
          {t('admin.consent.allow')}
        </Button>
      </div>
      <div style={{ ...row, alignItems: 'center' }}>
        <span style={caption}>{t('admin.consent.notYou', { name: person.name })}</span>
        <Button variant="ghost" size="sm" icon="log-out" onClick={onSignOut}>
          {t('admin.consent.signOut')}
        </Button>
      </div>
    </AuthCard>
  );
}
