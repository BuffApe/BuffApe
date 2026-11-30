// The playground and the served studio share the approved precision look.
import type { Theme } from '@buffcore/tokens';
import { theme as precision } from '../../../packages/admin-shell/src/workbench/theme.ts';

const tokenNames = { 'note-ink': 'color' } as const;
type DeclaredTokens = typeof tokenNames;

declare module '@buffcore/tokens' {
  interface ThemeTokenNames extends DeclaredTokens {}
}

export const theme: Theme = {
  ...precision,
  tokenNames,
  color: {
    ...precision.color,
    light: { ...precision.color.light, 'note-ink': '#23564a' },
    dark: { ...precision.color.dark, 'note-ink': '#a3d6c9' },
    contrast: { ...precision.color.contrast, 'note-ink': '#173d34' },
  },
  checks: [...(precision.checks ?? []), ['note-ink', 'surface-page', 4.5]],
};
