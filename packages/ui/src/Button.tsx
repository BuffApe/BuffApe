import type { ColorToken, NativeTheme } from '@buffcore/tokens';
import { ActivityIndicator, Pressable, Text } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon, type IconName } from './Icon.tsx';
import { useReducedMotion } from './motion.ts';
import { face, focusRing, type PressState, useTheme } from './theme.ts';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'tonal' | 'danger';
export type ControlSize = 'sm' | 'md' | 'lg';

/** Background at rest, hovered and pressed; text; border. `null` is transparent. */
type Look = {
  bg: [ColorToken | null, ColorToken | null, ColorToken | null];
  fg: ColorToken;
  bd: ColorToken | null;
};

const LOOKS: Record<ButtonVariant, Look> = {
  primary: { bg: ['brand-solid', 'brand-hover', 'brand-pressed'], fg: 'brand-on-solid', bd: null },
  secondary: {
    bg: ['surface-page', 'surface-hover', 'surface-pressed'],
    fg: 'text-strong',
    bd: 'border-control',
  },
  ghost: { bg: [null, 'surface-hover', 'surface-pressed'], fg: 'text-strong', bd: null },
  tonal: {
    bg: ['brand-tint', 'brand-tint-strong', 'brand-tint-strong'],
    fg: 'brand-ink',
    bd: null,
  },
  danger: {
    bg: ['surface-page', 'error-tint', 'error-tint-strong'],
    fg: 'error-ink',
    bd: 'error-border',
  },
};

/** Off: a muted surface, a control's edge (3:1) and readable words (4.5:1), at regular weight. */
const DISABLED: Look = {
  bg: ['surface-sunken', 'surface-sunken', 'surface-sunken'],
  fg: 'text-disabled',
  bd: 'border-control',
};

const ICON_SIZE = { sm: 'sm', md: 'md', lg: 'lg' } as const;

function lookFor(variant: ButtonVariant, off: boolean): Look {
  if (!off) return LOOKS[variant];
  return variant === 'ghost' ? { ...DISABLED, bg: [null, null, null], bd: null } : DISABLED;
}

const color = (theme: NativeTheme, token: ColorToken | null) =>
  token ? theme.color[token] : 'transparent';

/** A control's height (and least width): its size, but never under the theme's touch target. */
const touchSize = (theme: NativeTheme, size: ControlSize) =>
  Math.max(theme.size[`control-${size}`], theme.size.target);

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ControlSize;
  icon?: IconName;
  iconEnd?: IconName;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  onPress?: () => void;
  /** The label: a verb, in sentence case, through `t()`. It wraps when it is long. */
  children: string;
  testID?: string;
}

/** A button. At most one `primary` per screen, at the end of the ActionBar. */
export function Button({
  variant = 'primary',
  size = 'md',
  icon,
  iconEnd,
  loading = false,
  disabled = false,
  fullWidth = false,
  onPress,
  children,
  testID,
}: ButtonProps) {
  const off = disabled || loading;
  const quiet = disabled && !loading;
  const look = lookFor(variant, quiet);
  const theme = useTheme();
  // A pressed button shrinks a little, unless it is off or nothing should move.
  const still = useReducedMotion();
  const sink = !off && !still;
  return (
    <Pressable
      role="button"
      testID={testID}
      disabled={off}
      aria-disabled={off}
      aria-busy={loading}
      onPress={off ? undefined : onPress}
      style={(state) => styles.button(look, size, state as PressState, off, fullWidth, sink)}
    >
      {loading ? (
        <ActivityIndicator size="small" color={theme.color[look.fg]} />
      ) : (
        icon && <Icon name={icon} size={ICON_SIZE[size]} color={look.fg} />
      )}
      <Text style={styles.label(look.fg, size, quiet)}>{children}</Text>
      {iconEnd && !loading && <Icon name={iconEnd} size={ICON_SIZE[size]} color={look.fg} />}
    </Pressable>
  );
}

export interface IconButtonProps {
  icon: IconName;
  /** Said by screen readers; required, since there is no visible text. */
  label: string;
  variant?: 'ghost' | 'secondary';
  size?: ControlSize;
  /** A toggle's state: on shows the brand tint. */
  pressed?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

/** An icon-only button for chrome utilities (close, settings, back). */
export function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'md',
  pressed,
  disabled = false,
  onPress,
  testID,
}: IconButtonProps) {
  const fg: ColorToken = disabled ? 'text-disabled' : pressed ? 'brand-ink' : 'text-strong';
  return (
    <Pressable
      role="button"
      testID={testID}
      accessibilityLabel={label}
      aria-pressed={pressed}
      disabled={disabled}
      aria-disabled={disabled}
      onPress={disabled ? undefined : onPress}
      style={(state) => styles.iconButton(variant, size, state as PressState, disabled, pressed)}
    >
      <Icon name={icon} size={size === 'lg' ? 'lg' : 'md'} color={fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create((theme) => ({
  button: (
    look: Look,
    size: ControlSize,
    state: PressState,
    off: boolean,
    fullWidth: boolean,
    sink: boolean,
  ) => {
    const step = off ? 0 : state.pressed ? 2 : state.hovered ? 1 : 0;
    const height = touchSize(theme, size);
    return {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      gap: theme.space['space-2'],
      minHeight: height,
      minWidth: height,
      paddingHorizontal:
        theme.space[size === 'sm' ? 'space-3' : size === 'md' ? 'space-4' : 'space-6'],
      paddingVertical: theme.space['space-1'],
      backgroundColor: color(theme, look.bg[step] ?? null),
      borderColor: color(theme, look.bd),
      borderWidth: theme.border['border-width-control'],
      borderRadius: theme.radius['radius-control'],
      ...(fullWidth ? { alignSelf: 'stretch' as const } : {}),
      ...(state.pressed && sink
        ? {
            transform: [
              {
                scale: 1 - theme.interaction['press-depth'] * theme.interaction['motion-distance'],
              },
            ],
          }
        : {}),
      ...focusRing(theme, state.focused),
    };
  },
  label: (fg: ColorToken, size: ControlSize, quiet: boolean) => ({
    flexShrink: 1,
    textAlign: 'center' as const,
    color: theme.color[fg],
    fontFamily: face(theme.font.body),
    fontSize:
      theme.fontSize[
        size === 'sm' ? 'font-size-label' : size === 'md' ? 'font-size-body' : 'font-size-body-lg'
      ],
    lineHeight:
      theme.lineHeight[
        size === 'sm'
          ? 'line-height-label'
          : size === 'md'
            ? 'line-height-body'
            : 'line-height-body-lg'
      ],
    fontWeight: String(theme.weight[quiet ? 'weight-regular' : 'weight-semibold']) as '600',
  }),
  iconButton: (
    variant: 'ghost' | 'secondary',
    size: ControlSize,
    state: PressState,
    disabled: boolean,
    on: boolean | undefined,
  ) => {
    const side = touchSize(theme, size);
    const bg: ColorToken | null = disabled
      ? null
      : on
        ? 'brand-tint'
        : state.pressed
          ? 'surface-pressed'
          : state.hovered
            ? 'surface-hover'
            : variant === 'secondary'
              ? 'surface-page'
              : null;
    return {
      width: side,
      height: side,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      borderRadius: theme.radius['radius-control'],
      borderWidth: theme.border['border-width-control'],
      borderColor: color(theme, variant === 'secondary' ? 'border-control' : null),
      backgroundColor: color(theme, bg),
      ...focusRing(theme, state.focused),
    };
  },
}));
