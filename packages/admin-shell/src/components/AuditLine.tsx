// AuditLine: tells the operator that a named sensitive read is recorded.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/** Shown on every screen with a named sensitive read, so the operator knows the view is recorded. */
export function AuditLine({ children }: { children?: ReactNode }) {
  const t = useT();
  return (
    <div
      role="note"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        padding: 'var(--space-2) var(--space-3)',
        borderRadius: 'var(--radius-control)',
        background: 'var(--info-tint)',
        border: 'var(--border-width-hairline) solid var(--info-border)',
        fontSize: 'var(--font-size-caption)',
        lineHeight: 'var(--line-height-caption)',
        color: 'var(--info-ink)',
      }}
    >
      <Icon name="eye" size="var(--icon-sm)" />
      <span>{children ?? t('admin.audit.line')}</span>
    </div>
  );
}
