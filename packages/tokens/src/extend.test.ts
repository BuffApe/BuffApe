import { describe, expect, it } from 'vitest';
import { checkTheme } from './checks.ts';
import { extendTheme } from './extend.ts';
import { themes } from './index.ts';

const { neutral } = themes;

/** a tutoring app's Cobalt brand, from the BuffCore design system's "a tutoring app on Neutral" proof. */
const cobalt = {
  light: {
    'brand-solid': '#1e59cd',
    'brand-hover': '#1848a6',
    'brand-pressed': '#143678',
    'brand-on-solid': '#ffffff',
    'brand-tint': '#f0f5ff',
    'brand-tint-strong': '#deeaff',
    'brand-ink': '#1848a6',
    'brand-border': '#9bbeff',
    'focus-ring': '#3672e9',
    'text-link': '#1e59cd',
    'surface-selected': '#f0f5ff',
  },
  dark: {
    'brand-solid': '#9bbeff',
    'brand-hover': '#c3d8ff',
    'brand-pressed': '#deeaff',
    'brand-on-solid': '#0f244d',
    'brand-tint': '#19263f',
    'brand-tint-strong': '#1e345e',
    'brand-ink': '#c3d8ff',
    'brand-border': '#3672e9',
    'focus-ring': '#9bbeff',
    'text-link': '#9bbeff',
    'surface-selected': '#19263f',
  },
  contrast: {
    'brand-solid': '#002472',
    'brand-hover': '#001754',
    'brand-pressed': '#000e43',
    'brand-on-solid': '#ffffff',
    'brand-tint': '#f0f5ff',
    'brand-tint-strong': '#d7e5fe',
    'brand-ink': '#001f68',
    'brand-border': '#0d49bc',
    'focus-ring': '#013290',
    'text-link': '#002472',
    'surface-selected': '#e1ecfe',
  },
};

const acme = extendTheme(neutral, {
  key: 'acme',
  label: 'a tutoring app',
  color: cobalt,
  font: {
    display: ['Atkinson Hyperlegible Next', 'Atkinson Hyperlegible'],
    body: ['Atkinson Hyperlegible Next', 'Atkinson Hyperlegible'],
    mono: ['Atkinson Hyperlegible Mono'],
  },
});

describe('extendTheme', () => {
  it('builds a tutoring app on Neutral, which passes the checks', () => {
    expect(checkTheme(acme)).toEqual([]);
    expect(acme.extends).toBe('neutral');
  });

  it('changes only the slots given', () => {
    expect(acme.color.light['brand-solid']).toBe('#1e59cd');
    expect(acme.color.dark['focus-ring']).toBe('#9bbeff');
    expect(acme.color.light['surface-canvas']).toBe(neutral.color.light['surface-canvas']);
    expect(acme.color.contrast['success-solid']).toBe(neutral.color.contrast['success-solid']);
    expect(acme.font.body).toEqual(['Atkinson Hyperlegible Next', 'Atkinson Hyperlegible']);
    expect(acme.font.fallbacks).toEqual(neutral.font.fallbacks);
    expect(acme.radius).toEqual(neutral.radius);
    expect(acme.style).toEqual(neutral.style);
    expect(neutral.color.light['brand-solid']).toBe('#4b6586'); // the base is untouched
  });

  it('extends one level deep only', () => {
    expect(() => extendTheme(acme, { key: 'district', label: 'District' })).toThrow(
      'district: acme already extends neutral; extend a starter theme',
    );
  });

  it('adds modes that start from an existing mode, and product tokens', () => {
    const reader = extendTheme(neutral, {
      key: 'reader',
      label: 'Reader',
      modes: { 'warm-reading': 'light' },
      color: {
        light: cobalt.light,
        // Soft's warm neutrals, as a stand-in for a product's warm reading values
        'warm-reading': { 'surface-canvas': '#f9f5f1', 'surface-sunken': '#fdf9f5' },
      },
      tokens: {
        light: { 'highlight-read': '#deeaff' },
        dark: { 'highlight-read': '#1e345e' },
        contrast: { 'highlight-read': '#d7e5fe' },
      },
    });
    expect(Object.keys(reader.color)).toEqual(['light', 'dark', 'contrast', 'warm-reading']);
    expect(reader.color['warm-reading']?.['brand-solid']).toBe('#1e59cd'); // from the product's light
    expect(reader.color['warm-reading']?.['surface-canvas']).toBe('#f9f5f1');
    expect(reader.shadow['warm-reading']).toEqual(neutral.shadow.light);
    expect(reader.tokens?.['warm-reading']).toEqual({ 'highlight-read': '#deeaff' });
    expect(checkTheme(reader)).toEqual([]);
  });

  describe('checks: the product’s own text-on-color pairs', () => {
    /** A turn pill: its label (`turn-ink`) on its ground (`turn-bg`), in every mode. */
    const pill = (darkInk: string) =>
      extendTheme(neutral, {
        key: 'pills',
        label: 'Pills',
        color: cobalt,
        tokens: {
          light: { 'turn-bg': '#1e59cd', 'turn-ink': '#ffffff' },
          dark: { 'turn-bg': '#9bbeff', 'turn-ink': darkInk },
          contrast: { 'turn-bg': '#002472', 'turn-ink': '#ffffff' },
        },
        checks: [
          ['turn-ink', 'turn-bg', 4.5],
          ['brand-on-solid', 'brand-solid', 4.5],
        ],
      });

    it('passes when every pair meets its minimum in every mode', () => {
      const theme = pill('#0f244d');
      expect(theme.checks).toEqual([
        ['turn-ink', 'turn-bg', 4.5],
        ['brand-on-solid', 'brand-solid', 4.5],
      ]);
      expect(checkTheme(theme)).toEqual([]);
    });

    it('reports a pair that fails, in the mode where it fails', () => {
      expect(checkTheme(pill('#ffffff'))).toEqual([
        'dark: turn-ink on turn-bg is 1.87:1, needs 4.5:1',
      ]);
    });

    it('reports a pair that names something that is not a color in the mode', () => {
      const theme = extendTheme(neutral, {
        key: 'x',
        label: 'X',
        checks: [['text-body', 'nope', 4.5]],
      });
      expect(checkTheme(theme)).toEqual([
        'light: text-body on nope: nope is not a #rrggbb color',
        'dark: text-body on nope: nope is not a #rrggbb color',
        'contrast: text-body on nope: nope is not a #rrggbb color',
      ]);
    });

    it('leaves a theme without pairs as it was', () => {
      expect('checks' in acme).toBe(false);
    });
  });

  it('refuses modes that cannot be built', () => {
    const x = { key: 'x', label: 'X' };
    expect(() => extendTheme(neutral, { ...x, modes: { sepia: 'paper' } })).toThrow(
      'x: mode sepia starts from paper, not a mode',
    );
    expect(() => extendTheme(neutral, { ...x, modes: { dark: 'light' } })).toThrow(
      'x: mode dark already exists',
    );
    expect(() =>
      extendTheme(neutral, { ...x, color: { sepia: { 'surface-canvas': '#f9f5f1' } } }),
    ).toThrow('x: color.sepia is not a mode');
  });

  it('leaves the rest to checkTheme', () => {
    const theme = extendTheme(neutral, {
      key: 'x',
      label: 'X',
      modes: { dim: 'light' },
      color: { dim: { 'text-muted': '#9fa2a5' } }, // Neutral's dark text-subtle: too faint on light
      tokens: { light: { 'mastery-0': '#e7f8ea', 'brand-solid': '#1e59cd' } },
    });
    expect(checkTheme(theme)).toEqual([
      'dark: mastery-0 has no value',
      'dark: brand-solid has no value',
      'contrast: mastery-0 has no value',
      'contrast: brand-solid has no value',
      'dim: text-muted on surface-canvas is 2.37:1, needs 4.5:1',
      'dim: text-muted on surface-page is 2.57:1, needs 4.5:1',
      'dim: text-muted on surface-panel is 2.57:1, needs 4.5:1',
      'dim: text-muted on surface-sunken is 2.45:1, needs 4.5:1',
      'dim: text-muted on surface-hover is 2.20:1, needs 4.5:1',
      'dim: text-muted on surface-selected is 2.35:1, needs 4.5:1',
      'dim: text-muted on surface-overlay is 2.57:1, needs 4.5:1',
      'tokens: brand-solid is a semantic name; choose another',
    ]);
  });
});
