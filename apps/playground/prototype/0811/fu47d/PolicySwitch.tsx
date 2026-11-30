import { useT } from '@buffcore/i18n/react';
import { target } from './View.tsx';
/** Local drawing of an immutable policy; it has no change callback. */
export function PolicySwitch({
  label,
  on,
  describedBy,
}: {
  label: string;
  on: boolean;
  describedBy: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      role="switch"
      disabled
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      style={{
        ...target,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-2)',
        border: 0,
        paddingInline: 0,
        background: 'transparent',
        color: 'var(--text-body)',
        fontFamily: 'var(--font-body)',
        fontSize: 'var(--font-size-body-sm)',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-flex',
          justifyContent: on ? 'flex-end' : 'flex-start',
          flexShrink: 0,
          inlineSize: 'var(--space-12)',
          blockSize: 'var(--space-6)',
          borderRadius: 'var(--radius-pill)',
          background: 'var(--surface-pressed)',
          border: 'var(--border-width-control) solid var(--border-control)',
          boxSizing: 'border-box',
        }}
      >
        <span
          style={{
            inlineSize: 'var(--space-5)',
            blockSize: 'var(--space-5)',
            borderRadius: 'var(--radius-pill)',
            background: 'var(--text-muted)',
            alignSelf: 'center',
          }}
        />
      </span>
      <span>{t('fu47.policyOn')}</span>
    </button>
  );
}
