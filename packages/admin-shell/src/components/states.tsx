// Honest states: loading, empty and error, each said plainly.
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import type { ReactNode } from 'react';
import { Banner } from './Banner.tsx';
import { Button } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { bodyText, monoText } from './styles.ts';

/** A failed call in the reader's words: the API's message key through `t()`, else its sentence. */
export function describeError(t: T, error: unknown): string {
  if (error instanceof ApiCallError) return error.text(t);
  if (error instanceof TypeError) return t('admin.errors.offline');
  return t('core.errors.internal');
}

export function useDescribeError() {
  const t = useT();
  return (error: unknown) => describeError(t, error);
}

export function Loading({ label }: { label?: string }) {
  const t = useT();
  return (
    <div
      role="status"
      style={{
        ...bodyText,
        color: 'var(--text-muted)',
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-4) 0',
      }}
    >
      <span style={{ display: 'inline-flex', animation: 'ac-spin 900ms linear infinite' }}>
        <Icon name="loader-circle" size="var(--icon-sm)" />
      </span>
      {label ?? t('admin.common.loading')}
    </div>
  );
}

export function EmptyState({
  icon = 'info',
  title,
  children,
}: {
  icon?: IconName;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-10) var(--space-4)',
        textAlign: 'center',
      }}
    >
      <span style={{ color: 'var(--text-muted)' }}>
        <Icon name={icon} size="var(--icon-lg)" />
      </span>
      <strong style={{ color: 'var(--text-strong)', fontSize: 'var(--font-size-body)' }}>
        {title}
      </strong>
      {children && (
        <span style={{ ...bodyText, color: 'var(--text-muted)', maxWidth: 'var(--width-page)' }}>
          {children}
        </span>
      )}
    </div>
  );
}

/** What failed, the request ID that finds the log lines, and a way to try again. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useT();
  const requestId = error instanceof ApiCallError ? error.requestId : undefined;
  return (
    <Banner
      tone="error"
      title={describeError(t, error)}
      action={
        onRetry && (
          <Button variant="secondary" size="sm" icon="refresh-cw" onClick={onRetry}>
            {t('admin.common.retry')}
          </Button>
        )
      }
    >
      {requestId && (
        <span>
          {t('admin.common.requestId')} <code style={monoText}>{requestId}</code>
        </span>
      )}
    </Banner>
  );
}
