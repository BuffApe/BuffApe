import {
  type ColorToken,
  colorTokens,
  cssFontFamily,
  type NativeTheme,
  type ProductColorToken,
} from '@buffcore/tokens';
import { Platform, useWindowDimensions } from 'react-native';
import { useUnistyles } from 'react-native-unistyles';

/**
 * Unistyles knows our themes: every registered theme (e.g. `neutral-dark`) is one mode of a
 * theme from `@buffcore/tokens`, so stylesheets read only semantic tokens. This declaration types
 * this package's copy of Unistyles; in product code, type a stylesheet's theme as `NativeTheme`
 * (`StyleSheet.create((theme: NativeTheme) => ...)`) and read colors with `useTheme()`.
 */
declare module 'react-native-unistyles' {
  export interface UnistylesThemes {
    [name: string]: NativeTheme;
  }
}

/**
 * The current theme mode's values, for props that are not styles (an icon's stroke, a
 * placeholder color). The component re-renders when the theme or mode changes.
 */
export const useTheme = (): NativeTheme => useUnistyles().theme;

const semanticColors = new Set<string>(colorTokens);

/** Read a named color from the active mode's color group. */
export function textColor(theme: NativeTheme, name: ColorToken | ProductColorToken) {
  if (!Object.hasOwn(theme.color, name)) return undefined;
  if (semanticColors.has(name)) return theme.color[name];
  const registry: Readonly<Record<string, unknown>> | undefined = theme.tokenNames;
  if (registry && Object.hasOwn(registry, name) && registry[name] === 'color')
    return theme.color[name];
  return undefined;
}

/**
 * The person's scale (1 as designed; the app shell's `setScale`), for a product's own sizes:
 * `28 * useScale()`. In a stylesheet, multiply by `theme.scale` instead.
 */
export const useScale = (): number => useUnistyles().theme.scale;

/** A window narrower than this (in points) is a phone's: gutters narrow, the Margin folds, captions hide. */
export const PHONE_BREAKPOINT = 600;

/** Whether the window is a phone's width; follows the window as it resizes or turns. */
export const usePhone = (): boolean => useWindowDimensions().width < PHONE_BREAKPOINT;

/** Tones shared by Chip, Banner and the ActionBar: neutral, the brand, and the status families. */
export type Tone = 'neutral' | 'brand' | 'success' | 'attention' | 'error' | 'info' | 'not-started';

export interface ToneColors {
  tint: ColorToken;
  strong: ColorToken;
  border: ColorToken;
  solid: ColorToken;
  on: ColorToken;
  ink: ColorToken;
}

/** The six color tokens a tone uses (token names, so icons can resolve them too). */
export function toneTokens(tone: Tone = 'neutral'): ToneColors {
  if (tone === 'neutral') {
    return {
      tint: 'surface-sunken',
      strong: 'surface-hover',
      border: 'border-default',
      solid: 'text-subtle',
      on: 'text-inverse',
      ink: 'text-body',
    };
  }
  if (tone === 'brand') {
    return {
      tint: 'brand-tint',
      strong: 'brand-tint-strong',
      border: 'brand-border',
      solid: 'brand-solid',
      on: 'brand-on-solid',
      ink: 'brand-ink',
    };
  }
  return {
    tint: `${tone}-tint`,
    strong: `${tone}-tint-strong`,
    border: `${tone}-border`,
    solid: `${tone}-solid`,
    on: `${tone}-on-solid`,
    ink: `${tone}-ink`,
  };
}

/** The theme's face, with the platform's own fallback on the web (so a missing face never shows serif). */
export function face(family: string, mono = false): string {
  if (Platform.OS === 'web')
    return `${cssFontFamily(family)}, ${mono ? 'monospace' : 'system-ui, sans-serif'}`;
  if (family === 'system-ui') return Platform.OS === 'ios' ? 'System' : 'sans-serif';
  if (family === 'monospace' || family === 'ui-monospace')
    return Platform.OS === 'ios' ? 'Menlo' : 'monospace';
  return family;
}

/** Type styles from the theme: `heading-1` at most once per page, `title` for bars and sheets. */
export type TextVariant =
  | 'display'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'title'
  | 'body-lg'
  | 'body'
  | 'body-sm'
  | 'label'
  | 'caption';

const HEADINGS: readonly TextVariant[] = [
  'display',
  'heading-1',
  'heading-2',
  'heading-3',
  'title',
];

export function typeStyle(theme: NativeTheme, variant: TextVariant, mono = false) {
  const heading = HEADINGS.includes(variant);
  const weight = heading
    ? theme.weight['weight-heading']
    : variant === 'label'
      ? theme.weight['weight-semibold']
      : theme.weight['weight-regular'];
  return {
    fontFamily: face(theme.font[mono ? 'mono' : heading ? 'display' : 'body'], mono),
    fontSize: theme.fontSize[`font-size-${variant}`],
    lineHeight: theme.lineHeight[`line-height-${variant}`],
    fontWeight: String(weight) as '400',
  };
}

/** What Pressable passes to a style function (hovered and focused only on the web). */
export interface PressState {
  pressed: boolean;
  hovered?: boolean;
  focused?: boolean;
}

/**
 * Whether focus should show. On the web, the browser's own `:focus-visible`: keyboard focus shows,
 * a tap or click does not (a tapped button kept a ring that made it look ready to press).
 */
function focusVisible(): boolean {
  const focused = globalThis.document?.activeElement;
  try {
    return focused ? focused.matches(':focus-visible') : true;
  } catch {
    return true; // an engine without `:focus-visible`: every focus shows
  }
}

/** The visible focus ring every focusable control shows for keyboard focus, or none. */
export function focusRing(theme: NativeTheme, focused: boolean | undefined) {
  return focused && focusVisible()
    ? {
        outlineColor: theme.color['focus-ring'],
        outlineWidth: theme.border['focus-ring-width'],
        outlineOffset: theme.border['focus-ring-gap'],
        outlineStyle: 'solid' as const,
      }
    : { outlineStyle: 'solid' as const, outlineWidth: 0 };
}
