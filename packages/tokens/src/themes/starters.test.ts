import { describe, expect, it } from 'vitest';
import { checkTheme, contrastRatio, themes } from '../index.ts';
import { colorTokens } from '../semantic.ts';

const offered = [themes.clear, themes.warm, themes.bold];

describe('the offered starter looks', () => {
  it('ship beside the starters products already build on', () => {
    expect(Object.keys(themes)).toEqual(['neutral', 'soft', 'clear', 'warm', 'bold']);
    expect(offered.map((theme) => theme.key)).toEqual(['clear', 'warm', 'bold']);
  });

  it.each(offered)('$label is a complete theme that passes every check', (theme) => {
    expect(Object.keys(theme.color)).toEqual(['light', 'dark', 'contrast']);
    for (const mode of Object.values(theme.color))
      for (const name of colorTokens) expect(mode[name], name).toMatch(/^#[0-9a-f]{6}$|^rgba/);
    expect(checkTheme(theme)).toEqual([]);
  });

  it.each(offered)('$label keeps its words readable at 4.5:1 in light and dark', (theme) => {
    const pairs = [
      ['text-strong', 'surface-page'],
      ['text-body', 'surface-panel'],
      ['text-muted', 'surface-sunken'],
      ['text-subtle', 'surface-page'],
      ['brand-on-solid', 'brand-solid'],
      ['brand-ink', 'brand-tint'],
    ] as const;
    for (const mode of [theme.color.light, theme.color.dark])
      for (const [text, ground] of pairs)
        expect(contrastRatio(mode[text], mode[ground]), `${text} on ${ground}`).toBeGreaterThan(
          4.5,
        );
  });

  it('look different from one another: ground, main color, type and corners', () => {
    const differ = (pick: (theme: (typeof offered)[number]) => unknown) =>
      new Set(offered.map((theme) => JSON.stringify(pick(theme)))).size;
    expect(differ((theme) => theme.color.light['surface-page'])).toBe(3);
    expect(differ((theme) => theme.color.light['brand-solid'])).toBe(3);
    expect(differ((theme) => theme.radius['radius-control'])).toBe(3);
    expect(differ((theme) => [theme.font.display, theme.weight['weight-heading']])).toBe(3);
    expect(themes.warm.font.display).toContain('serif');
    expect(contrastRatio(themes.bold.color.light['surface-page'], '#000000')).toBeLessThan(1.5);
  });
});
