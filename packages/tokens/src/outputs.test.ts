import { describe, expect, it } from 'vitest';
import { extendTheme } from './extend.ts';
import {
  colorTokens,
  fallbackOrder,
  numberTokens,
  scripts,
  shadowTokens,
  themes,
} from './index.ts';
import { toCss } from './outputs/css.ts';
import { scaleNative, toNative } from './outputs/native.ts';
import type { Theme } from './theme.ts';

declare module './theme.ts' {
  interface ThemeTokenNames {
    'radius-card': 'radius';
    'shadow-raised': 'shadow';
    live: 'color';
  }
}

/** The CSS rules of a stylesheet, by selector. */
const rulesOf = (css: string) =>
  Object.fromEntries(css.split('\n\n').map((rule) => [rule.slice(0, rule.indexOf(' {')), rule]));

const modeSelector = (mode: string) =>
  mode === 'light'
    ? ':root, :root [data-mode="light"]'
    : `:root[data-mode="${mode}"], :root [data-mode="${mode}"]`;

describe('toCss', () => {
  it.each(Object.values(themes))('sets every $label color and shadow in every mode', (theme) => {
    const rules = rulesOf(toCss(theme));
    for (const mode of ['light', 'dark', 'contrast'] as const) {
      const rule = rules[modeSelector(mode)];
      for (const name of colorTokens)
        expect(rule).toContain(`--${name}: ${theme.color[mode][name]};`);
      for (const name of shadowTokens)
        expect(rule).toContain(`--${name}: ${theme.shadow[mode][name]};`);
    }
  });

  it('sets every other token once, on the root, with its unit', () => {
    const root = rulesOf(toCss(themes.neutral))[':root'];
    for (const { names } of Object.values(numberTokens)) {
      for (const name of names) expect(root).toContain(`--${name}: `);
    }
    expect(root).toContain('--space-0: 0px;');
    expect(root).toContain('--space-4: 16px;');
    expect(root).toContain('--border-width-control: 1.5px;');
    expect(root).toContain('--weight-heading: 700;');
    expect(root).toContain('--tracking-tight: -0.015em;');
    expect(root).toContain('--duration-fast: 140ms;');
    expect(root).toContain('--press-depth: 0.02;');
    expect(root).toContain('--motion-distance: 1;');
    expect(root).toContain('--ease-standard: cubic-bezier(0.2, 0, 0, 1);');
    expect(root).toContain(
      '--font-body: "Public Sans", "Noto Sans", "Noto Sans Ethiopic", "Noto Sans SC", "Noto Sans KR", "Noto Sans JP", "Noto Sans Arabic", system-ui, sans-serif;',
    );
    expect(root).toContain(
      '--font-mono: "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;',
    );
  });

  it("puts the reader's own Chinese, Japanese or Korean face first", () => {
    const css = toCss(themes.neutral);
    const block = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    expect(block(':root:lang(ja)')).toContain(
      '--font-body: "Public Sans", "Noto Sans", "Noto Sans Ethiopic", "Noto Sans JP", "Noto Sans SC", "Noto Sans KR", "Noto Sans Arabic", system-ui, sans-serif;',
    );
    expect(block(':root:lang(ko)')).toContain(
      '--font-display: "Public Sans", "Noto Sans", "Noto Sans Ethiopic", "Noto Sans KR", "Noto Sans SC", "Noto Sans JP", "Noto Sans Arabic", system-ui, sans-serif;',
    );
    // Chinese and every other language read the default order: no rule of their own.
    expect(css).not.toContain(':lang(zh)');
    expect(fallbackOrder('zh-CN')).toEqual([...scripts]);
    expect(fallbackOrder('ru')).toEqual([...scripts]);
    expect(fallbackOrder('ja')).toEqual([
      'latin',
      'ethiopic',
      'japanese',
      'chinese',
      'korean',
      'arabic',
    ]);
    expect(fallbackOrder('ko-KR')).toEqual([
      'latin',
      'ethiopic',
      'korean',
      'chinese',
      'japanese',
      'arabic',
    ]);
  });

  it('follows the device dark setting and reduced motion', () => {
    const rules = rulesOf(toCss(themes.neutral));
    const dark = rules['@media (prefers-color-scheme: dark)'];
    expect(dark).toContain(':root:not([data-mode]) {');
    for (const name of colorTokens)
      expect(dark).toContain(`--${name}: ${themes.neutral.color.dark[name]};`);
    expect(rules['@media (prefers-reduced-motion: reduce)']).toContain('--motion-distance: 0;');
  });

  it('emits declared system families as CSS keywords', () => {
    const theme = {
      ...themes.neutral,
      font: {
        ...themes.neutral.font,
        display: ['system-ui'],
        body: ['system-ui'],
        mono: ['monospace'],
      },
    } satisfies Theme;
    const root = rulesOf(toCss(theme))[':root'];
    expect(root).toContain('--font-display: system-ui,');
    expect(root).toContain('--font-body: system-ui,');
    expect(root).toContain('--font-mono: monospace,');
  });

  it('quotes family names and escapes quotes and backslashes in CSS', () => {
    const theme = {
      ...themes.neutral,
      font: { ...themes.neutral.font, body: ['Space Face', 'Face "Name" \\ Test'] as const },
    };
    expect(toCss(theme)).toContain(String.raw`--font-body: "Space Face", "Face \"Name\" \\ Test",`);
  });

  it('scopes to a given selector', () => {
    const css = toCss(themes.soft, { selector: '.soft' });
    expect(css.startsWith('.soft {')).toBe(true);
    expect(css).toContain('.soft, .soft [data-mode="light"] {');
    expect(css).toContain('.soft[data-mode="dark"], .soft [data-mode="dark"] {');
    expect(css).toContain('.soft:not([data-mode]) {');
    expect(css).not.toContain(':root');
  });

  it('includes product tokens and added modes', () => {
    const theme = extendTheme(themes.neutral, {
      key: 'reader',
      label: 'Reader',
      modes: { 'warm-reading': 'light' },
      tokens: {
        light: { 'highlight-read': '#deeaff' },
        dark: { 'highlight-read': '#1e345e' },
        contrast: { 'highlight-read': '#d7e5fe' },
      },
    });
    const rules = rulesOf(toCss(theme));
    expect(rules[modeSelector('dark')]).toContain('--highlight-read: #1e345e;');
    expect(rules[modeSelector('warm-reading')]).toContain('--highlight-read: #deeaff;');
    expect(rules[modeSelector('warm-reading')]).toContain('--surface-canvas: #f3f6fa;');
  });

  it('exports the card fill in the mode that sets it and clears it in other modes', () => {
    const theme = extendTheme(themes.neutral, {
      key: 'cards',
      label: 'Cards',
      color: { light: { 'surface-card': '#ffffff' } },
    });
    const rules = rulesOf(toCss(theme));
    expect(rules[modeSelector('light')]).toContain('--surface-card: #ffffff;');
    expect(rules[modeSelector('dark')]).toContain('--surface-card: initial;');
    expect(rules['@media (prefers-color-scheme: dark)']).toContain('--surface-card: initial;');
    const native = toNative(theme);
    expect(native.light.color['surface-card']).toBe('#ffffff');
    expect(native.dark.color['surface-card']).toBeUndefined();
  });

  it('exports typed colors and shadows to CSS and keeps typed radii in the native theme', () => {
    const tokenNames = {
      live: 'color',
      'radius-card': 'radius',
      'shadow-raised': 'shadow',
    } as const;
    const theme = extendTheme(themes.neutral, {
      key: 'product',
      label: 'Product',
      tokenNames,
      color: { light: { live: '#13375a' } },
      radius: { 'radius-card': 18 },
      shadow: { light: { 'shadow-raised': '0 2px 4px #000000' } },
    });
    const rules = rulesOf(toCss(theme));
    expect(rules[modeSelector('light')]).toContain('--live: #13375a;');
    expect(rules[modeSelector('light')]).toContain('--shadow-raised: 0 2px 4px #000000;');
    const native = toNative(theme);
    expect(native.light.radius['radius-card']).toBe(18);
    expect(native.light.color.live).toBe('#13375a');
    expect(scaleNative(native.dark, 0.75).tokenNames).toEqual(tokenNames);
  });

  it('has no physical left or right', () => {
    expect(toCss(themes.neutral)).not.toMatch(/\b(left|right)\b/);
  });
});

describe('toNative', () => {
  it.each(Object.values(themes))('gives $label as plain values per mode', (theme: Theme) => {
    const native = toNative(theme);
    expect(Object.keys(native)).toEqual(['light', 'dark', 'contrast']);
    for (const mode of ['light', 'dark', 'contrast'] as const) {
      expect(native[mode].mode).toBe(mode);
      expect(native[mode].color).toEqual(theme.color[mode]);
      expect(native[mode].shadow).toEqual(theme.shadow[mode]);
      for (const group of Object.keys(numberTokens) as (keyof typeof numberTokens)[]) {
        for (const value of Object.values(native[mode][group])) expect(typeof value).toBe('number');
      }
    }
  });

  it('keeps numbers as numbers and resolves one face per family', () => {
    const { light, dark } = toNative(themes.soft);
    expect(light.space['space-4']).toBe(16);
    expect(light.size['control-md']).toBe(48);
    expect(light.radius['radius-control']).toBe(999);
    expect(light.border['border-width-panel']).toBe(0);
    expect(light.duration['duration-fast']).toBe(160);
    expect(light.tracking['tracking-tight']).toBe(-0.015);
    expect(light.easing['ease-emphasis']).toEqual([0.34, 1.56, 0.64, 1]);
    expect(light.font).toEqual({ display: 'Nunito', body: 'Nunito', mono: 'IBM Plex Mono' });
    expect(light.style.controls).toBe('pill');
    expect(light.tokens).toEqual({});
    expect(dark.color['brand-solid']).toBe('#d5ade2');
    expect(light.scale).toBe(1);
  });
});

describe('scaleNative', () => {
  const base = toNative(themes.neutral).light;

  it('multiplies type, spacing and control sizes; layout widths and the rest stay', () => {
    const big = scaleNative(base, 1.3);
    expect(big.scale).toBe(1.3);
    expect(big.fontSize['font-size-body']).toBeCloseTo(16 * 1.3);
    expect(big.lineHeight['line-height-body']).toBeCloseTo(24 * 1.3);
    expect(big.space['space-4']).toBeCloseTo(16 * 1.3);
    expect(big.size['control-md']).toBeCloseTo(44 * 1.3);
    expect(big.size.target).toBeCloseTo(44 * 1.3);
    expect(big.size['icon-md']).toBeCloseTo(20 * 1.3);
    expect(big.size['height-top-bar']).toBeCloseTo(64 * 1.3);
    for (const width of ['width-page', 'width-wide', 'width-margin', 'width-rail'] as const)
      expect(big.size[width]).toBe(base.size[width]);
    expect(big.radius).toBe(base.radius);
    expect(big.border).toBe(base.border);
    expect(big.weight).toBe(base.weight);
    expect(big.color).toBe(base.color);
    expect(big.interaction).toBe(base.interaction);
  });

  it('never changes what it is given, and 1 gives the values back', () => {
    const before = structuredClone(base);
    scaleNative(base, 1.15);
    expect(base).toEqual(before);
    expect(scaleNative(base, 1)).toBe(base);
  });
});
