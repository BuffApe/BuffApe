// IconButton: a button with only an icon.
import type { CSSProperties } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { focusRing, useInteraction } from './interaction.ts';
import { usePendingPress } from './pending-press.ts';

export interface IconButtonProps {
  id?: string;
  icon: IconName;
  /** Shown as the tooltip and read by screen readers. */
  label: string;
  variant?: 'ghost' | 'secondary';
  size?: 'sm' | 'md' | 'lg';
  pressed?: boolean;
  /** A pressed button keeps the plain look; `aria-pressed` still says it is on. */
  quiet?: boolean;
  disabled?: boolean;
  /** A returned promise keeps the button off, and deaf to another press, until it settles. */
  onClick?: () => unknown;
  style?: CSSProperties;
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
}

export function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'md',
  pressed,
  quiet = false,
  disabled: asDisabled = false,
  onClick,
  style,
  ...aria
}: IconButtonProps) {
  const [st, h] = useInteraction();
  const [pending, press] = usePendingPress(onClick);
  const disabled = asDisabled || pending;
  const d = { sm: 'var(--control-sm)', md: 'var(--control-md)', lg: 'var(--control-lg)' }[size];
  const on = pressed === true && !quiet;
  const bg = disabled
    ? 'transparent'
    : on
      ? 'var(--brand-tint)'
      : st.pressed
        ? 'var(--surface-pressed)'
        : st.hover
          ? 'var(--surface-hover)'
          : variant === 'secondary'
            ? 'var(--surface-page)'
            : 'transparent';
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      // Pending work keeps the attribute off: a disabled button would drop focus to the page.
      disabled={asDisabled}
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      onClick={press}
      {...aria}
      {...h}
      style={{
        width: d,
        height: d,
        flex: 'none',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 'var(--radius-control)',
        background: bg,
        border: `var(--border-width-control) solid ${variant === 'secondary' ? 'var(--border-control)' : 'transparent'}`,
        color: disabled ? 'var(--text-disabled)' : on ? 'var(--brand-ink)' : 'var(--text-strong)',
        cursor: disabled ? 'default' : 'pointer',
        padding: 0,
        transition: 'background var(--duration-fast) var(--ease-standard)',
        ...focusRing(st.focus),
        ...style,
      }}
    >
      <Icon name={icon} size={size === 'lg' ? 'var(--icon-lg)' : 'var(--icon-md)'} />
    </button>
  );
}
