import { neutral } from './themes/neutral.ts';
import { soft } from './themes/soft.ts';

export { checkTheme, contrastRatio, setAsideWords } from './checks.ts';
export { extendTheme, type ThemeOverrides } from './extend.ts';
export { cssFontFamily, isSystemFont } from './fonts.ts';
export { toCss } from './outputs/css.ts';
export { type NativeTheme, scaleNative, toNative } from './outputs/native.ts';
export * from './semantic.ts';
export type {
  Bezier,
  Colors,
  ContrastCheck,
  Faces,
  Font,
  NumberValues,
  PerMode,
  ProductColorToken,
  Shadows,
  Theme,
  ThemeAllowance,
  ThemeTokenNames,
} from './theme.ts';

/** The starter themes. A product theme extends one of them with `extendTheme`. */
export const themes = { neutral, soft };
