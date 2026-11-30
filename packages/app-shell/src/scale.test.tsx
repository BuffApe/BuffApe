import { type ColorToken, scaleNative, themes, toNative } from '@buffcore/tokens';
import { Button, Page, Text, useScale } from '@buffcore/ui';
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { StyleSheet, UnistyleDependency, UnistylesRuntime } from 'react-native-unistyles';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { configureThemes, setScale } from './themes.ts';

const designed = { neutral: toNative(themes.neutral), soft: toNative(themes.soft) };
const neutral = designed.neutral.light;
const px = (el: HTMLElement, prop: 'fontSize' | 'lineHeight' | 'minHeight' | 'maxWidth') =>
  Number.parseFloat(el.style[prop]);

let configured: Parameters<typeof StyleSheet.configure>[0] | undefined;
beforeAll(() => {
  configureThemes(themes.neutral, { dev: true });
  configured = vi.mocked(StyleSheet.configure).mock.calls[0]?.[0];
});
afterEach(() => {
  cleanup();
  setScale(1);
});

describe('setScale', () => {
  it('on the web, Unistyles draws without CSS variables, so styles on the page follow a change', () => {
    // With CSS variables only colors would follow; numbers stayed until a component re-rendered,
    // which is why `Text` kept its size when a tutoring app scaled the theme.
    expect(configured?.settings).toMatchObject({ CSSVars: false });
  });

  it('on the web, every style function says it reads the theme, so a stylesheet first used after setScale shows it', () => {
    // Unistyles computes a stylesheet when it is created and again on a change of theme only if
    // it knows the stylesheet reads the theme. Its Babel plugin marks a style function only on
    // what the function returns, so without this mark a stylesheet of functions kept its scale-1
    // values when first used after setScale. (packages/cli's scale-browser test draws it.)
    const sheet = (theme: typeof neutral) => ({
      text: (big: boolean) => ({
        fontSize: theme.fontSize[big ? 'font-size-display' : 'font-size-body'],
      }),
      box: { padding: theme.space['space-2'] },
    });
    const styles = StyleSheet.create(sheet) as unknown as ReturnType<typeof sheet>;
    expect(Reflect.get(styles.text, 'uni__dependencies')).toEqual([UnistyleDependency.Theme]);
    expect(styles.text(false)).toMatchObject({ fontSize: neutral.fontSize['font-size-body'] });
    expect(styles.box).toMatchObject({ padding: neutral.space['space-2'] });
    const plain = { box: { padding: 4 } };
    expect(StyleSheet.create(plain)).toBe(plain); // and so does a stylesheet that is not a function
  });

  it('on the web, a style function keeps what else it already depends on', () => {
    const wide = Object.assign((n: number) => ({ width: n }), {
      uni__dependencies: [UnistyleDependency.Breakpoints],
    });
    const styles = StyleSheet.create(() => ({ wide })) as unknown as { wide: typeof wide };
    expect(Reflect.get(styles.wide, 'uni__dependencies')).toEqual([
      UnistyleDependency.Breakpoints,
      UnistyleDependency.Theme,
    ]);
  });

  it('gives equal colors distinct rule keys and keeps the concrete color values', () => {
    const sheet = (theme: typeof neutral) => ({
      ink: (token: ColorToken, _options?: unknown) => ({ color: theme.color[token] }),
      shadow: {
        variants: {
          tone: {
            primary: { shadowColor: theme.color['brand-on-solid'] },
            inverse: { shadowColor: theme.color['text-inverse'] },
          },
        },
        compoundVariants: [{ tone: 'inverse', styles: { shadowOpacity: 0.2 } }],
      },
    });
    const styles = StyleSheet.create(sheet) as unknown as ReturnType<typeof sheet>;
    const key = (style: object) => Reflect.get(style, 'unistyles_buffcore');
    const primary = styles.ink('brand-on-solid');
    const inverse = styles.ink('text-inverse');
    expect(primary.color).toBe(inverse.color);
    expect(key(primary)).not.toEqual(key(inverse));
    expect(key(styles.ink('brand-on-solid', { pressed: false }))).toEqual(
      key(styles.ink('brand-on-solid', { pressed: false })),
    );
    const cycle = { nested: {} };
    cycle.nested = cycle;
    expect(key(styles.ink('brand-on-solid', cycle))).toEqual(
      key(styles.ink('brand-on-solid', cycle)),
    );
    const variants = styles.shadow.variants.tone;
    expect(variants.primary.shadowColor).toBe(variants.inverse.shadowColor);
    expect(key(variants.primary)).not.toEqual(key(variants.inverse));
    expect(styles.shadow.compoundVariants[0]?.styles.shadowOpacity).toBe(0.2);
  });

  it('scales every mode of every registered theme, always from the values as designed', () => {
    const each = (check: (name: string, values: typeof neutral) => void) => {
      for (const [key, modes] of Object.entries(designed))
        for (const [mode, values] of Object.entries(modes)) check(`${key}-${mode}`, values);
    };
    setScale(1.3);
    each((name, values) =>
      expect(UnistylesRuntime.getTheme(name)).toEqual(scaleNative(values, 1.3)),
    );
    setScale(1.15); // never 1.3 × 1.15
    expect(UnistylesRuntime.getTheme('soft-dark').fontSize['font-size-body']).toBeCloseTo(
      designed.soft.dark.fontSize['font-size-body'] * 1.15,
    );
    setScale(1);
    each((name, values) => expect(UnistylesRuntime.getTheme(name)).toEqual(values));
    expect(() => setScale(0)).toThrow('positive');
  });

  it("puts BuffCore's components and a product's own sizes in step; layout widths stay", () => {
    setScale(1.3);
    expect(renderHook(() => useScale()).result.current).toBe(1.3);
    const { container } = render(
      <Page density="compact">
        <Text variant="heading-1">Fractions</Text>
        <Button>Check</Button>
      </Page>,
    );
    const heading = screen.getByRole('heading', { name: 'Fractions' });
    expect(px(heading, 'fontSize')).toBeCloseTo(neutral.fontSize['font-size-heading-1'] * 1.3);
    expect(px(heading, 'lineHeight')).toBeCloseTo(
      neutral.lineHeight['line-height-heading-1'] * 1.3,
    );
    const button = screen.getByRole('button', { name: 'Check' });
    expect(px(button, 'minHeight')).toBeCloseTo(neutral.size.target * 1.3);
    expect(px(screen.getByText('Check'), 'fontSize')).toBeCloseTo(
      neutral.fontSize['font-size-body'] * 1.3,
    );
    // The compact Page keeps its own (smaller) spacing, scaled; its column keeps its width.
    const page = container.firstElementChild as HTMLElement;
    expect(Number.parseFloat(page.style.paddingTop)).toBeCloseTo(neutral.space['space-4'] * 1.3);
    expect(px(page.firstElementChild as HTMLElement, 'maxWidth')).toBe(neutral.size['width-page']);

    cleanup();
    setScale(1);
    render(<Text variant="heading-1">Fractions</Text>);
    expect(px(screen.getByRole('heading'), 'fontSize')).toBe(
      neutral.fontSize['font-size-heading-1'],
    );
  });
});
