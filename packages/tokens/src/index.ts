import { bold } from './themes/bold.ts';
import { clear } from './themes/clear.ts';
import { neutral } from './themes/neutral.ts';
import { soft } from './themes/soft.ts';
import { warm } from './themes/warm.ts';

export { checkTheme, contrastRatio, setAsideWords } from './checks.ts';
export { extendTheme, type ThemeOverrides } from './extend.ts';
export {
  type FontFile,
  fontFaceCss,
  fontFileSuffix,
  themeFamilies,
  themeFontFiles,
} from './font-files.ts';
export { cssFontFamily, isSystemFont } from './fonts.ts';
export { applyLookChange, type LookChange, lookChange } from './look.ts';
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

/**
 * The starter themes. A product theme extends one of them with `extendTheme`. Clear, Warm and Bold
 * are the directions a new product is offered first; Neutral and Soft stay for products built on them.
 */
export const themes = { neutral, soft, clear, warm, bold };
