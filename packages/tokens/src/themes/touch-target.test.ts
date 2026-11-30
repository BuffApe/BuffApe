import { describe, expect, it } from 'vitest';
import { extendTheme, themes, toCss, toNative } from '../index.ts';

describe.each(Object.values(themes))('$label small controls', (theme) => {
  it('uses the touch target in CSS and every native mode', () => {
    expect(theme.size['control-sm']).toBe(theme.size.target);
    expect(theme.size.target).toBeGreaterThanOrEqual(44);
    expect(toCss(theme)).toContain(`--control-sm: ${theme.size.target}px;`);
    for (const mode of Object.values(toNative(theme))) {
      expect(mode.size['control-sm']).toBe(mode.size.target);
    }
  });

  it('keeps a product’s explicit small control size', () => {
    const size = theme.key === 'neutral' ? 36 : 40;
    const product = extendTheme(theme, {
      key: 'product',
      label: 'Product',
      size: { 'control-sm': size },
    });
    expect(product.size['control-sm']).toBe(size);
    expect(product.size.target).toBe(theme.size.target);
    expect(toCss(product)).toContain(`--control-sm: ${size}px;`);
    for (const mode of Object.values(toNative(product))) {
      expect(mode.size['control-sm']).toBe(size);
    }
  });
});
