import { describe, expect, it } from 'vitest';
import { checkTheme, contrastRatio, hue, setAsideWords } from './checks.ts';
import { contrastRatio as exported, extendTheme, themes } from './index.ts';
import type { Colors, Theme } from './theme.ts';

const copy = (theme: Theme): Theme => structuredClone(theme);

describe('contrastRatio', () => {
  it('is exported from the package', () => {
    expect(exported).toBe(contrastRatio);
  });

  it('matches WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 6);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.542, 3);
    expect(contrastRatio('#ffffff', '#767676')).toBe(contrastRatio('#767676', '#ffffff'));
  });
});

describe('hue', () => {
  it('gives the OKLCH hue in degrees', () => {
    expect(hue('#ff0000')).toBeCloseTo(29.234, 2);
    expect(hue('#00ff00')).toBeCloseTo(142.495, 2);
    expect(hue('#0000ff')).toBeCloseTo(264.052, 2);
  });
});

describe('checkTheme', () => {
  it.each(Object.values(themes))('passes the $label starter theme in every mode', (theme) => {
    expect(Object.keys(theme.color)).toEqual(['light', 'dark', 'contrast']);
    expect(checkTheme(theme)).toEqual([]);
  });

  it('checks contrast and the format of an optional card fill in each mode', () => {
    const theme = extendTheme(themes.neutral, {
      key: 'cards',
      label: 'Cards',
      color: { light: { 'surface-card': '#ffffff' } },
    });
    expect(checkTheme(theme)).toEqual([]);
    theme.color.light['surface-card'] = '#eeeeee';
    expect(checkTheme(theme)).toContain(
      'light: text-disabled on surface-card is 4.34:1, needs 4.5:1',
    );
    theme.color.light['surface-card'] = theme.color.light['info-ink'];
    expect(checkTheme(theme)).toContain('light: info-ink on surface-card is 1.00:1, needs 4.5:1');
    theme.color.contrast['surface-card'] = theme.color.contrast['text-muted'];
    expect(checkTheme(theme)).toContain(
      'contrast: text-muted on surface-card is 1.00:1, needs 7:1',
    );
    theme.color.dark['surface-card'] = 'white';
    expect(checkTheme(theme)).toContain('dark: surface-card must be #rrggbb');
  });

  it('sets aside only the checks a theme names in allow, and the starter themes name none', () => {
    for (const starter of Object.values(themes)) expect(starter.allow).toBeUndefined();
    const theme = copy(themes.neutral);
    theme.color.light['border-control'] = '#d1d0c9';
    theme.color.light['border-strong'] = '#d1d0c9';
    theme.color.light['success-ink'] = '#4fbf8f';
    const found = checkTheme(theme);
    expect(
      found.some((p) => /^light: border-control on surface-canvas is .*needs 3:1$/.test(p)),
    ).toBe(true);
    expect(found.some((p) => p.startsWith('light: success-ink on'))).toBe(true);

    theme.allow = ['control-edges'];
    expect(checkTheme(theme).some((p) => p.includes('border-'))).toBe(false);
    expect(checkTheme(theme).some((p) => p.startsWith('light: success-ink on'))).toBe(true);
    theme.allow = ['control-edges', 'status-words'];
    expect(checkTheme(theme)).toEqual([]);

    // The focus ring and every other word stay checked.
    theme.color.light['focus-ring'] = '#d1d0c9';
    theme.color.light['text-muted'] = '#d1d0c9';
    expect(checkTheme(theme)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^light: focus-ring on surface-canvas is .*needs 3:1$/),
        expect.stringMatching(/^light: text-muted on surface-canvas is/),
      ]),
    );
  });

  it('keeps every check in contrast mode, and names the status words set aside elsewhere', () => {
    const theme = copy(themes.neutral);
    expect(setAsideWords(theme, 'light').size).toBe(0);
    theme.allow = ['status-words', 'control-edges'];
    const light = setAsideWords(theme, 'light');
    expect(light).toContain(theme.color.light['success-ink'].toLowerCase());
    expect(light).toContain(theme.color.light['error-on-solid'].toLowerCase());
    expect(light).not.toContain(theme.color.light['text-body'].toLowerCase());
    expect(setAsideWords(theme, 'contrast').size).toBe(0);
    theme.color.contrast['border-control'] = theme.color.contrast['surface-canvas'];
    theme.color.contrast['success-ink'] = theme.color.contrast['surface-canvas'];
    const found = checkTheme(theme);
    expect(found.some((p) => p.startsWith('contrast: border-control on'))).toBe(true);
    expect(found.some((p) => p.startsWith('contrast: success-ink on'))).toBe(true);
  });

  it('keeps a disabled control readable: its words at 4.5:1 on its surface and the page', () => {
    const theme = copy(themes.neutral);
    theme.color.light['text-disabled'] = '#9fa2a5'; // v0.1's washed-out grey
    expect(checkTheme(theme)).toEqual([
      'light: text-disabled on surface-canvas is 2.37:1, needs 4.5:1',
      'light: text-disabled on surface-page is 2.57:1, needs 4.5:1',
      'light: text-disabled on surface-panel is 2.57:1, needs 4.5:1',
      'light: text-disabled on surface-sunken is 2.45:1, needs 4.5:1',
      'light: text-disabled on surface-overlay is 2.57:1, needs 4.5:1',
    ]);
  });

  it('checks disabled words in the modes a product adds', () => {
    const paper = { 'surface-sunken': '#fbf0e2', 'text-disabled': '#aaa093' };
    const faint = extendTheme(themes.neutral, {
      key: 'x',
      label: 'X',
      modes: { paper: 'light' },
      color: { paper },
    });
    expect(checkTheme(faint)).toContain(
      'paper: text-disabled on surface-sunken is 2.29:1, needs 4.5:1',
    );
    const readable = extendTheme(themes.neutral, {
      key: 'x',
      label: 'X',
      modes: { paper: 'light' },
      color: { paper: { ...paper, 'text-disabled': '#6e6558' } },
    });
    expect(checkTheme(readable)).toEqual([]);
  });

  it('reports each kind of problem', () => {
    const broken = copy(themes.neutral);
    broken.color.dark['text-muted'] = '#36383b'; // Neutral's dark border-default: too faint for text
    broken.color.light['brand-solid'] = '#047e39'; // the success green
    broken.color.light['focus-ring'] = 'blue';
    delete (broken.color.contrast as Partial<Colors>)['info-ink'];
    broken.space['space-4'] = Number.NaN;

    const problems = checkTheme(broken);
    expect(problems).toContain('contrast: info-ink has no value');
    expect(problems).toContain('light: focus-ring must be #rrggbb');
    expect(problems).toContain('space-4 has no value');
    expect(problems).toContain('light: brand-solid is 0° from success-solid in hue, needs 60°');
    expect(problems).toContain('dark: text-muted on surface-page is 1.57:1, needs 4.5:1');
    expect(problems.filter((p) => p.startsWith('dark: text-muted on '))).toHaveLength(7);
    expect(problems).toHaveLength(11);
  });

  it('holds high contrast to 7:1', () => {
    const theme = copy(themes.neutral);
    theme.color.contrast['text-subtle'] = theme.color.light['text-subtle']; // 5.76:1 on white
    expect(checkTheme(theme)).toEqual([
      'contrast: text-subtle on surface-page is 5.76:1, needs 7:1',
      'contrast: text-subtle on surface-panel is 5.76:1, needs 7:1',
      'contrast: text-subtle on surface-overlay is 5.76:1, needs 7:1',
    ]);
  });

  it('needs light, dark and contrast modes', () => {
    const theme = copy(themes.soft);
    delete (theme.color as Partial<Theme['color']>).contrast;
    expect(checkTheme(theme)).toEqual(['contrast: mode is missing']);
  });

  it('needs a fallback face for every script', () => {
    const theme = copy(themes.soft);
    delete (theme.font.fallbacks as Partial<Theme['font']['fallbacks']>).korean;
    expect(checkTheme(theme)).toEqual(['font: no korean fallback']);
  });

  it('needs a Japanese fallback face too', () => {
    const theme = copy(themes.neutral);
    expect(theme.font.fallbacks.japanese).toBe('Noto Sans JP');
    expect(checkTheme(theme)).toEqual([]);
    delete (theme.font.fallbacks as Partial<Theme['font']['fallbacks']>).japanese;
    expect(checkTheme(theme)).toEqual(['font: no japanese fallback']);
  });
});
