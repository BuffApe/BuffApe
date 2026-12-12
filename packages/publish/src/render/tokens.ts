// A block renderer's styles read the theme's tokens only (`var(--space-4)`). A misnamed one draws
// nothing and nothing refuses it, so a product's test asks for the ones its theme doesn't define.
import type { App } from '@buffcore/server';
import { blockRenderers } from './blocks.ts';
import { FRAME_CSS } from './styles.ts';

/** The custom properties a style sheet defines (`--name:`). */
const defined = (css: string) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

/**
 * The tokens each block renderer's `css` reads without a fallback (`var(--name)`) that neither
 * `themeCss` (the product's theme as CSS: `toCss(theme)` from `@buffcore/tokens`), the frame's
 * styles nor the renderer's own CSS defines, by block type; empty when every one is found.
 */
export function unknownTokens(app: App, themeCss: string): Record<string, string[]> {
  const known = new Set([...defined(themeCss), ...defined(FRAME_CSS)]);
  const found: Record<string, string[]> = {};
  for (const [type, renderer] of blockRenderers.entries(app)) {
    const css = renderer.css ?? '';
    const own = defined(css);
    const read = new Set([...css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)].map((m) => m[1] as string));
    const missing = [...read].filter((name) => !known.has(name) && !own.has(name));
    if (missing.length) found[type] = missing;
  }
  return found;
}
