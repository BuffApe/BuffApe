// Button. Ported from BuffCore's design system. Components read only semantic tokens; every word is a prop
// or comes through t().
import { type ButtonHTMLAttributes, type CSSProperties, type MouseEvent, useContext } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { focusRing, useInteraction } from './interaction.ts';
import { QuietPrimary, useStudioLook } from './look.ts';
import { usePendingPress } from './pending-press.ts';

const SIZES = {
  sm: {
    h: 'var(--control-sm)',
    px: 'var(--space-3)',
    fs: 'var(--font-size-label)',
    ic: 'var(--icon-sm)',
  },
  md: {
    h: 'var(--control-md)',
    px: 'var(--space-4)',
    fs: 'var(--font-size-body-sm)',
    ic: 'var(--icon-md)',
  },
  lg: {
    h: 'var(--control-lg)',
    px: 'var(--space-6)',
    fs: 'var(--font-size-body)',
    ic: 'var(--icon-lg)',
  },
} as const;

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'tonal' | 'danger';

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'style' | 'onClick'> {
  /** A returned promise keeps the button loading, and deaf to another press, until it settles. */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown;
  variant?: ButtonVariant;
  size?: keyof typeof SIZES;
  icon?: IconName;
  iconEnd?: IconName;
  loading?: boolean;
  fullWidth?: boolean;
  style?: CSSProperties;
}

/** One primary Button per screen, at the end of the action bar. Labels are verbs. */
export function Button({
  variant: asked = 'primary',
  size = 'md',
  icon,
  iconEnd,
  loading: asLoading = false,
  disabled = false,
  fullWidth = false,
  type = 'button',
  onClick,
  children,
  style,
  'aria-disabled': ariaDisabled,
  ...rest
}: ButtonProps) {
  const [st, h] = useInteraction();
  const [pending, press] = usePendingPress(onClick);
  const loading = asLoading || pending;
  const studio = useStudioLook();
  const quietPrimary = useContext(QuietPrimary);
  const variant = asked === 'primary' && quietPrimary ? 'secondary' : asked;
  const z = SIZES[size];
  const off = disabled || loading;
  const look = {
    primary: {
      bg: st.pressed
        ? 'var(--brand-pressed)'
        : st.hover
          ? 'var(--brand-hover)'
          : 'var(--brand-solid)',
      fg: 'var(--brand-on-solid)',
      bd: 'transparent',
    },
    secondary: {
      bg: st.pressed
        ? 'var(--surface-pressed)'
        : st.hover
          ? 'var(--surface-hover)'
          : 'var(--surface-page)',
      fg: 'var(--text-strong)',
      bd: 'var(--border-control)',
    },
    ghost: {
      bg: st.pressed ? 'var(--surface-pressed)' : st.hover ? 'var(--surface-hover)' : 'transparent',
      fg: 'var(--text-strong)',
      bd: 'transparent',
    },
    tonal: {
      bg: st.pressed || st.hover ? 'var(--brand-tint-strong)' : 'var(--brand-tint)',
      fg: 'var(--brand-ink)',
      bd: 'transparent',
    },
    danger: {
      bg: st.pressed
        ? 'var(--error-tint-strong)'
        : st.hover
          ? 'var(--error-tint)'
          : 'var(--surface-page)',
      fg: 'var(--error-ink)',
      bd: 'var(--error-border)',
    },
  }[variant];
  // Off: a muted surface, a control's edge (3:1) and readable words (4.5:1), at regular weight.
  const quiet = disabled && !loading;
  const c = quiet
    ? {
        bg: variant === 'ghost' ? 'transparent' : 'var(--surface-sunken)',
        fg: 'var(--text-disabled)',
        bd: variant === 'ghost' ? 'transparent' : 'var(--border-control)',
      }
    : studio && look.bg === 'var(--surface-page)'
      ? { ...look, bg: 'transparent' }
      : look;
  return (
    <button
      type={type}
      // Pending work keeps the attribute off: a disabled button would drop focus to the page.
      disabled={disabled || asLoading}
      aria-disabled={pending || ariaDisabled}
      aria-busy={loading || undefined}
      // While pending the press still runs: it cancels the click's default (a form's submit).
      onClick={disabled || asLoading ? undefined : press}
      {...h}
      {...rest}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-2)',
        minHeight: z.h,
        minWidth: z.h,
        paddingInline: z.px,
        width: fullWidth ? '100%' : undefined,
        background: c.bg,
        color: c.fg,
        border: `var(--border-width-control) solid ${c.bd}`,
        borderRadius: 'var(--radius-control)',
        fontFamily: 'var(--font-body)',
        fontSize: studio && size === 'md' ? 'var(--font-size-body)' : z.fs,
        fontWeight: quiet
          ? 'var(--weight-regular)'
          : studio
            ? 'var(--weight-medium)'
            : 'var(--weight-semibold)',
        lineHeight: 1.2,
        cursor: off ? 'default' : 'pointer',
        transform:
          st.pressed && !off
            ? 'scale(calc(1 - var(--press-depth) * var(--motion-distance)))'
            : 'none',
        transition:
          'background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-emphasis)',
        ...focusRing(st.focus),
        ...style,
      }}
    >
      {loading ? (
        <span style={{ display: 'inline-flex', animation: 'ac-spin 900ms linear infinite' }}>
          <Icon name="loader-circle" size={z.ic} />
        </span>
      ) : (
        icon && <Icon name={icon} size={z.ic} />
      )}
      {children}
      {iconEnd && !loading && <Icon name={iconEnd} size={z.ic} />}
    </button>
  );
}
