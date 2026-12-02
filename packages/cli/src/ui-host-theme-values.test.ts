import { type Theme, toCss } from '@buffcore/tokens';
import { describe, expect, it } from 'vitest';
import { harborTheme } from '../../../apps/playground/prototype/studio-host-theme.ts';
import { extendStudioTheme } from '../../admin-shell/src/workbench/host-theme.ts';
import { theme as studioTheme } from '../../admin-shell/src/workbench/theme.ts';
import { checkedTheme, themeProblems } from './commands/ui/theme-option.ts';
import { isShadow } from './commands/ui/theme-values.ts';

const BREAK = ')} body{display:none} :root{';
const refusal = (theme: unknown) => {
  try {
    checkedTheme(theme as Theme);
  } catch (error) {
    return (error as Error).message;
  }
  return '';
};
const withLight = (patch: Record<string, unknown>, group: 'shadow' | 'color' = 'shadow') =>
  ({
    ...harborTheme,
    [group]: { ...harborTheme[group], light: { ...harborTheme[group].light, ...patch } },
  }) as Theme;

describe('a host theme whose values would write CSS of their own', () => {
  it.each<[string, Theme, RegExp]>([
    [
      'a shadow that closes the rule',
      withLight({ 'shadow-overlay': 'red; } body { display:none } :root {' }),
      /- light: shadow-overlay must be none, or shadows/,
    ],
    [
      'a shadow that loads a URL',
      withLight({ 'shadow-panel': 'url(javascript:alert(1))' }),
      /- light: shadow-panel must be none, or shadows/,
    ],
    [
      'an easing with text in it',
      {
        ...harborTheme,
        easing: { ...harborTheme.easing, 'ease-standard': [0, 0, BREAK, 1] },
      } as unknown as Theme,
      /- easing: ease-standard must be four numbers/,
    ],
    [
      'an easing that is not finite',
      {
        ...harborTheme,
        easing: { ...harborTheme.easing, 'ease-standard': [0, 0, Number.NaN, 1] },
      } as unknown as Theme,
      /- easing: ease-standard must be four numbers/,
    ],
    [
      'a mode whose name leaves the selector',
      {
        ...harborTheme,
        color: { ...harborTheme.color, 'x"], body{display:none} [a="': harborTheme.color.dark },
      } as Theme,
      /- x"\], body\{display:none\} \[a=": not one of the studio's modes/,
    ],
    [
      'a mode the studio does not have',
      { ...harborTheme, color: { ...harborTheme.color, sepia: harborTheme.color.light } } as Theme,
      /- sepia: not one of the studio's modes/,
    ],
    [
      "a product token carrying a rule's end",
      { ...harborTheme, tokens: { light: { 'mastery-1': BREAK } } } as unknown as Theme,
      /- light: mastery-1 must be a #rrggbb color, a length, a number or a shadow/,
    ],
    [
      'a token name carrying a rule',
      withLight({ 'x: red; } body {': '#ffffff' }, 'color'),
      /- light: x: red; \} body \{ is not a token name/,
    ],
    [
      'a color that is not #rrggbb',
      withLight({ 'surface-card': 'red; } body {' }, 'color'),
      /- light: surface-card must be a #rrggbb, rgb\(\) or rgba\(\) color/,
    ],
    [
      'a font family with a new line',
      { ...harborTheme, font: { ...harborTheme.font, body: ['Inter\n} body {'] } } as Theme,
      /- font: body must list family names/,
    ],
    [
      'a fallback family with a quote',
      {
        ...harborTheme,
        font: { ...harborTheme.font, fallbacks: { ...harborTheme.font.fallbacks, latin: 'A"; }' } },
      } as Theme,
      /- font: fallbacks.latin must list family names/,
    ],
    [
      'a number given as text',
      {
        ...harborTheme,
        space: { ...harborTheme.space, 'space-1': `4${BREAK}` },
      } as unknown as Theme,
      /- space: space-1 must be a number/,
    ],
    [
      "checks set aside beyond the studio's own",
      { ...harborTheme, allow: ['control-edges', 'text-contrast'] } as unknown as Theme,
      /- allow: a host's theme may set aside only the studio's own checks/,
    ],
  ])('refuses %s at start', (_name, theme, problem) => {
    const message = refusal(theme);
    expect(message).toMatch(/^The studio cannot start with this theme \(\d+ problems\):/);
    expect(message).toMatch(problem);
  });

  it('lists every problem at once, each one once', () => {
    const theme = {
      ...withLight({ 'shadow-overlay': BREAK, 'shadow-panel': 'url(x)' }),
      allow: ['anything'],
    } as unknown as Theme;
    const problems = themeProblems(theme);
    expect(problems.filter((p) => p.includes('shadow-'))).toHaveLength(2);
    expect(problems.some((p) => p.startsWith('allow:'))).toBe(true);
    expect(new Set(problems).size).toBe(problems.length);
  });
});

describe('the host themes the studio takes', () => {
  it.each<[string, Theme]>([
    ["the playground's host theme", harborTheme],
    ["the studio's own theme", studioTheme],
    [
      'extendStudioTheme with shadows and fonts of its own',
      extendStudioTheme({
        key: 'tide_2',
        label: 'Tide — Studio',
        shadow: {
          light: { 'shadow-panel': '0 1px 2px rgba(0,0,0,0.06), inset 0 0 0 1px #00000014' },
          contrast: { 'shadow-panel': '0 0 0 2px #000000' },
        },
        font: { display: ['Source Sans 3', 'system-ui'], body: ['Noto Sans JP'] },
      }),
    ],
  ])('accepts %s unchanged', (_name, theme) => {
    expect(themeProblems(theme)).toEqual([]);
    expect(checkedTheme(theme)).toEqual(JSON.parse(JSON.stringify(theme)));
  });

  it('reads shadows by their parts', () => {
    for (const ok of ['none', '0 0 0 2px #000', '0 -1px 0.5em rgb(0 0 0 / 0.4)', '1px 1px #f00'])
      expect(isShadow(ok)).toBe(true);
    for (const bad of [
      '',
      ',',
      '0 0 red',
      '0 0 0 1px #000,',
      'expression(1)',
      '0 /* */ 1px',
      'rgba(0,0,0)x',
    ])
      expect(isShadow(bad)).toBe(false);
  });
});

describe('a product theme in toCss', () => {
  it('drops a declaration or a mode that would leave its rule, and changes nothing valid', () => {
    const valid = toCss(studioTheme);
    const broken = {
      ...studioTheme,
      color: { ...studioTheme.color, 'x"], body{display:none} [a="': studioTheme.color.dark },
      tokens: {
        light: { ok: '#123456', bad: BREAK, 'x: 1; } body {': '1px', svg: 'url("a;b{c}")' },
      },
    } as unknown as Theme;
    const css = toCss(broken);
    expect(css).not.toContain('body{display:none}');
    expect(css).not.toContain('x: 1');
    expect(css).toContain('--ok: #123456;');
    expect(css).toContain('--svg: url("a;b{c}");');
    expect(toCss(studioTheme)).toBe(valid);
    expect(valid).toContain('--shadow-overlay: 0 20px 48px');
  });
});
