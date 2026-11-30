// What the form controls share: the label and control styles, and the help or error line.
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from './Icon.tsx';

export const fieldLabel: CSSProperties = {
  fontSize: 'var(--font-size-label)',
  lineHeight: 'var(--line-height-label)',
  fontWeight: 'var(--weight-semibold)',
  color: 'var(--text-strong)',
};

/** Read by screen readers, not shown. */
export const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

export function controlStyle(focus: boolean, error: boolean, disabled: boolean): CSSProperties {
  return {
    width: '100%',
    boxSizing: 'border-box',
    minHeight: 'var(--control-md)',
    padding: 'var(--space-2) var(--space-3)',
    borderRadius: 'var(--radius-control)',
    border: `${focus || error ? 'var(--border-width-selected)' : 'var(--border-width-control)'} solid ${
      error ? 'var(--error-solid)' : focus ? 'var(--brand-solid)' : 'var(--border-control)'
    }`,
    background: disabled ? 'var(--surface-sunken)' : 'var(--surface-page)',
    color: disabled ? 'var(--text-disabled)' : 'var(--text-strong)',
    fontFamily: 'var(--font-body)',
    fontSize: 'var(--font-size-body-sm)',
    lineHeight: 'var(--line-height-body)',
    outline: 'none',
    boxShadow: focus ? '0 0 0 var(--focus-ring-width) var(--brand-tint-strong)' : 'none',
    transition: 'border-color var(--duration-fast) var(--ease-standard)',
  };
}

export function FieldHelp({
  id,
  help,
  error,
}: {
  id: string;
  help?: ReactNode;
  error?: ReactNode;
}) {
  if (!error && !help) return null;
  return (
    <div
      id={id}
      style={{
        display: 'flex',
        gap: 'var(--space-1)',
        alignItems: 'center',
        fontSize: 'var(--font-size-label)',
        lineHeight: 'var(--line-height-label)',
        color: error ? 'var(--error-ink)' : 'var(--text-muted)',
      }}
    >
      {error && <Icon name="circle-alert" size="var(--icon-sm)" />}
      {error || help}
    </div>
  );
}
