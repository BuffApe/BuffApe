// A host's theme for the studio: the studio's own theme with the host's tokens over it. `extendTheme`
// takes starter themes only (one level deep), and the studio's theme is already one level down, so
// this does the same one step on top of it and keeps the studio's two set-aside checks.
import { extendTheme, type Theme, type ThemeOverrides } from '@buffcore/tokens';
import { theme as studioTheme } from './theme.ts';

/** Run `checkTheme` on the result; `createUiServer({ theme })` refuses one with any problem. */
export function extendStudioTheme(overrides: ThemeOverrides): Theme {
  const { extends: _starter, ...base } = studioTheme;
  return {
    ...extendTheme(base, overrides),
    extends: studioTheme.key,
    ...(studioTheme.allow ? { allow: studioTheme.allow } : {}),
  };
}
