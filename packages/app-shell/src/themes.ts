import { type NativeTheme, scaleNative, type Theme, themes, toNative } from '@buffcore/tokens';
import { Platform } from 'react-native';
import { StyleSheet, UnistylesRuntime } from 'react-native-unistyles';

import { prepareWebStyles } from './web-styles.ts';

export { deviceMode } from './theme-mode.ts';

/** What a person picks in Settings. `system` captures the device mode once. Themes may add modes. */
export type Mode = 'system' | 'light' | 'dark' | 'contrast' | (string & {});

export interface ThemeChoice {
  key: string;
  label: string;
  /** The modes this theme has: light, dark and contrast, plus any the product adds. */
  modes: readonly string[];
}

const state: {
  product?: ThemeChoice;
  choices: ThemeChoice[];
  /** Every registered theme mode as designed, at scale 1: what `setScale` starts from. */
  unscaled: Record<string, NativeTheme>;
  scale: number;
} = { choices: [], unscaled: {}, scale: 1 };

/** Unistyles' name for one mode of a theme, e.g. `neutral-dark`. */
export const themeName = (key: string, mode: string) => `${key}-${mode}`;

/**
 * Register the product's theme (and in development the starter themes, to compare) with
 * Unistyles. Call it in the app's entry file, before anything imports a component: Unistyles
 * computes stylesheets when their module loads.
 *
 * ```ts
 * // index.ts
 * import './src/themes'; // calls configureThemes(theme)
 * import 'expo-router/entry';
 * ```
 */
export function configureThemes(
  theme: Theme,
  { dev = process.env.NODE_ENV !== 'production' }: { dev?: boolean } = {},
): void {
  if (state.product) return;
  const list = dev ? [theme, ...Object.values(themes).filter((t) => t.key !== theme.key)] : [theme];
  const registry: Record<string, NativeTheme> = {};
  const choices: ThemeChoice[] = [];
  for (const t of list) {
    const modes = Object.entries(toNative(t));
    for (const [mode, values] of modes) registry[themeName(t.key, mode)] = values;
    choices.push({ key: t.key, label: t.label, modes: modes.map(([mode]) => mode) });
  }
  // In development, one more slot the studio's Brand step draws a look in before it is the theme.
  if (dev)
    for (const [mode, values] of Object.entries(toNative(theme)))
      registry[themeName(PREVIEW, mode)] = values;
  state.product = choices[0] as ThemeChoice;
  state.choices = choices;
  state.unscaled = registry;
  StyleSheet.configure({
    themes: registry,
    settings: {
      // Stylesheets load before the app or scene provider can choose its active mode.
      initialTheme: themeName(theme.key, 'light'),
      // On the web, Unistyles' CSS variables carry only a theme's strings (colors), and a style
      // already on the page is not redrawn when the theme changes: numbers (sizes, spacing, type)
      // would stay as first drawn until the component renders again. Without them, every style
      // on the page is redrawn from the new theme, so `setScale` reaches every component.
      CSSVars: false,
    },
  });
  if (Platform.OS === 'web') prepareWebStyles();
}

/** The development-only theme slot a look is drawn in (never a choice in Settings). */
export const PREVIEW = 'look-preview';

/**
 * Draw `look` in the preview slot, in each of its modes the slot has (development only): the studio
 * shows a look before it becomes the product's theme. False when there is no slot (a release).
 */
export function previewLook(look: Theme): boolean {
  configuredThemes();
  const modes = Object.entries(toNative(look)).filter(
    ([mode]) => state.unscaled[themeName(PREVIEW, mode)],
  );
  if (!modes.length) return false;
  for (const [mode, values] of modes) {
    const name = themeName(PREVIEW, mode);
    state.unscaled[name] = values;
    UnistylesRuntime.updateTheme(name, () => scaleNative(values, state.scale));
  }
  return true;
}

/**
 * Show the app at a person's scale: 1 is the theme as designed (a tutoring app: 1.15 or 1.3 by
 * grade). Type, spacing and control sizes are multiplied in every registered theme and mode,
 * always from the values as designed, so 1 restores them exactly; layout widths stay. Components
 * follow at once; a product's own sizes multiply by `useScale()` (or `theme.scale` in a
 * stylesheet). Set it when the person using the app changes, and back to 1 when no one is.
 */
export function setScale(factor: number): void {
  configuredThemes();
  if (!(factor > 0)) throw new Error(`setScale needs a positive number, not ${factor}.`);
  if (factor === state.scale) return;
  state.scale = factor;
  for (const [name, values] of Object.entries(state.unscaled)) {
    UnistylesRuntime.updateTheme(name, () => scaleNative(values, factor));
  }
}

/** The product's theme and the themes a person (in development) can switch between. */
export function configuredThemes(): { product: ThemeChoice; choices: ThemeChoice[] } {
  if (!state.product) {
    throw new Error(
      'Call configureThemes(theme) in the app entry file, before the app shell loads.',
    );
  }
  return { product: state.product, choices: state.choices };
}
