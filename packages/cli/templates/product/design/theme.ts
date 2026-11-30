// {{name}}'s theme: the app, admin console and prototype take it from here (THEMING_AND_UI.md).
import { extendTheme, themes } from '@buffcore/tokens';

const tokenNames = { BrandInk: 'color' } as const;
type DeclaredTokens = typeof tokenNames;

declare module '@buffcore/tokens' {
  interface ThemeTokenNames extends DeclaredTokens {}
}

const base = themes.neutral;
export const theme = extendTheme(base, {
  key: '{{name}}',
  label: '{{name}}',
  tokenNames,
  color: {
    light: { BrandInk: base.color.light['text-link'] },
    dark: { BrandInk: base.color.dark['text-link'] },
    contrast: { BrandInk: base.color.contrast['text-link'] },
  },
  checks: [['BrandInk', 'surface-page', 4.5]],
});
