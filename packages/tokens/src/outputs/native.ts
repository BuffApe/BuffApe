import type { EasingToken, Style } from '../semantic.ts';
import type { Bezier, Colors, NumberValues, PerMode, Shadows, Theme } from '../theme.ts';

/** One mode of a theme for React Native: numbers in px, ms or em; colors as strings. */
export interface NativeTheme extends NumberValues {
  key: string;
  mode: string;
  style: Style;
  color: Colors;
  tokenNames?: Theme['tokenNames'];
  /** CSS box-shadow strings, for React Native's `boxShadow` style. */
  shadow: Shadows;
  tokens: Record<string, string>;
  /** The first face of each family; the app loads it and the platform falls back per script. */
  font: { display: string; body: string; mono: string };
  easing: Record<EasingToken, Bezier>;
  /** The person's scale these values are drawn at: 1 as designed (`scaleNative`). */
  scale: number;
}

/** A theme as plain objects, one per mode. Expects a theme that passes `checkTheme`. */
export function toNative(theme: Theme): PerMode<NativeTheme> {
  const out: Record<string, NativeTheme> = {};
  for (const [mode, color] of Object.entries(theme.color)) {
    out[mode] = {
      key: theme.key,
      mode,
      style: theme.style,
      color,
      ...(theme.tokenNames ? { tokenNames: theme.tokenNames } : {}),
      shadow: theme.shadow[mode] as Shadows,
      tokens: theme.tokens?.[mode] ?? {},
      font: { display: theme.font.display[0], body: theme.font.body[0], mono: theme.font.mono[0] },
      space: theme.space,
      radius: theme.radius,
      size: theme.size,
      border: theme.border,
      weight: theme.weight,
      fontSize: theme.fontSize,
      lineHeight: theme.lineHeight,
      tracking: theme.tracking,
      duration: theme.duration,
      easing: theme.easing,
      interaction: theme.interaction,
      scale: 1,
    };
  }
  return out as PerMode<NativeTheme>;
}

/**
 * One mode at a person's scale: type (sizes and line heights), spacing and control sizes
 * multiplied by `factor`; layout widths (`width-*`), radii, borders and everything else as they
 * are. Pass the unscaled values, so scales never compound and 1 gives them back unchanged.
 */
export function scaleNative(theme: NativeTheme, factor: number): NativeTheme {
  if (factor === 1) return theme;
  const times = <K extends string>(values: Record<K, number>, keep = (_name: string) => false) =>
    Object.fromEntries(
      Object.entries<number>(values).map(([name, v]) => [name, keep(name) ? v : v * factor]),
    ) as Record<K, number>;
  return {
    ...theme,
    space: times(theme.space),
    size: times(theme.size, (name) => name.startsWith('width-')),
    fontSize: times(theme.fontSize),
    lineHeight: times(theme.lineHeight),
    scale: theme.scale * factor,
  };
}
