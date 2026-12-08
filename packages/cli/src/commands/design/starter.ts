// A theme that keeps a starter's brand color looks like every other product started from it.
import { type Theme, themes } from '@buffcore/tokens';
import type { Tell } from './tells.ts';

const modes = ['light', 'dark'] as const;

/** One hint when the product's brand color, light and dark, is still its starter's. */
export function starterBrand(theme: Theme): Tell[] {
  const base = theme.extends ?? theme.key;
  if (!Object.hasOwn(themes, base)) return [];
  const starter = themes[base as keyof typeof themes];
  const same = modes.every(
    (mode) => theme.color[mode]['brand-solid'] === starter.color[mode]['brand-solid'],
  );
  return same ? [{ kind: 'starter', file: 'design/theme.ts', line: 1, base: starter.label }] : [];
}
