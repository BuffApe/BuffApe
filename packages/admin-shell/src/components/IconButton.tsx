// IconButton: a button with only an icon.
import type { CSSProperties } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { focusRing, useInteraction } from './interaction.ts';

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
  onClick?: () => void;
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
  disabled = false,
  onClick,
  style,
  ...aria
}: IconButtonProps) {
  const [st, h] = useInteraction();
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
      disabled={disabled}
      onClick={onClick}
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
