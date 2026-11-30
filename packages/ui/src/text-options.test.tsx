import { checkTheme, extendTheme, themes, toCss, toNative } from '@buffcore/tokens';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Text, useTheme } from './index.ts';
import { drawIn, resetMode } from './test/readable.ts';

const tokenNames = {
  live: 'color',
  BrandInk: 'color',
  '3d-ink': 'color',
  'note-ink': 'color',
  'radius-card': 'radius',
  'shadow-raised': 'shadow',
} as const;
type DeclaredTokens = typeof tokenNames;

declare module '@buffcore/tokens' {
  interface ThemeTokenNames extends DeclaredTokens {}
}

const light = {
  live: '#13375a',
  BrandInk: '#313b43',
  red: '#ff0000',
  typo: '#ff0000',
  'radius-card': '#ff0000',
};
const product = extendTheme(themes.neutral, {
  key: 'product',
  label: 'Product',
  tokenNames,
  color: {
    light,
    dark: { live: '#a7c7e7' },
  },
  radius: { 'radius-card': 18 },
  shadow: { light: { 'shadow-raised': '0 2px 4px #000000' } },
  tokens: { light: { 'note-ink': '#313b43', lvei: '#13375a', '#ff0000': '#ff0000' } },
});

afterEach(() => {
  cleanup();
  resetMode();
});

it.each([
  ['light', 'rgb(19, 55, 90)'],
  ['dark', 'rgb(167, 199, 231)'],
] as const)('reads the product token in %s', (mode, color) => {
  drawIn('product', toNative(product)[mode]);

  function ProductText() {
    const theme = useTheme();
    const radius: number | undefined = theme.radius['radius-card'];
    const shadow: string | undefined = theme.shadow['shadow-raised'];
    return (
      <div style={{ borderRadius: radius, boxShadow: shadow }}>
        <Text color="live">Available</Text>
      </div>
    );
  }

  render(<ProductText />);
  const text = screen.getByText('Available');
  expect(text.style.color).toBe(color);
  expect(text.parentElement?.style.borderRadius).toBe('18px');
  expect(text.parentElement?.style.boxShadow).toBe(mode === 'light' ? '0 2px 4px #000000' : '');
});

it('refuses undeclared names and raw colors at the type and runtime boundaries', () => {
  drawIn('product', toNative(product).light);
  render(
    <>
      {/* @ts-expect-error: a misspelled token */}
      <Text color="lvei">Unknown</Text>
      {/* @ts-expect-error: a raw color */}
      <Text color="#ff0000">Raw</Text>
      {/* @ts-expect-error: a radius belongs to a different group */}
      <Text color="radius-card">Radius</Text>
    </>,
  );
  for (const label of ['Unknown', 'Raw', 'Radius']) {
    expect(screen.getByText(label).style.color).toBe('');
  }
});

it('only reads declared colors from the color group', () => {
  drawIn('product', toNative(product).light);
  render(<Text color="note-ink">Note</Text>);
  expect(screen.getByText('Note').style.color).toBe('');
});

it('preserves the case of a declared color name', () => {
  drawIn('product', toNative(product).light);
  const ink = 'BrandInk';
  render(<Text color={ink}>Ink</Text>);
  expect(screen.getByText('Ink').style.color).toBe('rgb(49, 59, 67)');
});

it('draws a declared digit-prefixed color that the theme checks and exports', () => {
  const theme = extendTheme(themes.neutral, {
    key: 'depth',
    label: 'Depth',
    tokenNames: { '3d-ink': 'color' },
    color: { light: { '3d-ink': '#313b43' } },
  });
  expect(checkTheme(theme)).toEqual([]);
  expect(toCss(theme)).toContain('--3d-ink: #313b43;');
  drawIn('depth', toNative(theme).light);
  render(<Text color="3d-ink">Depth ink</Text>);
  expect(screen.getByText('Depth ink').style.color).toBe('rgb(49, 59, 67)');
});

it.each(['red', 'typo'] as const)(
  'ignores an undeclared color %s in an override variable',
  (name) => {
    drawIn('product', toNative(product).light);
    render(
      // @ts-expect-error: the name is absent from the registry
      <Text color={name}>Unknown color</Text>,
    );
    expect(screen.getByText('Unknown color').style.color).toBe('');
  },
);

it.each(['#ff0000', '__proto__', 'constructor'] as const)(
  'rejects %s when the color group has a value but the registry only inherits the name',
  (name) => {
    const theme = toNative(product).light;
    const color = { ...theme.color, [name]: '#ff0000' };
    const registry = Object.setPrototypeOf({ ...tokenNames }, { [name]: 'color' });
    drawIn('invalid', { ...theme, color, tokenNames: registry });
    render(
      // @ts-expect-error: the name is absent from the registry
      <Text color={name}>Invalid key</Text>,
    );
    expect(screen.getByText('Invalid key').style.color).toBe('');
  },
);

it('typechecks exact custom names in the color, radius and shadow overrides', () => {
  expect(
    extendTheme(themes.neutral, {
      key: 'names',
      label: 'Names',
      // @ts-expect-error: the declared color is live
      color: { light: { live: '#13375a', lvei: '#13375a' } },
      // @ts-expect-error: the declared radius is radius-card
      radius: { 'radius-card': 18, 'radius-crad': 18 },
      // @ts-expect-error: the declared shadow is shadow-raised
      shadow: { light: { 'shadow-raised': 'none', 'shadow-rasied': 'none' } },
    }).key,
  ).toBe('names');
});

it('uses tabular figures on the web only when requested', () => {
  render(
    <>
      <Text tabular>128</Text>
      <Text>345</Text>
    </>,
  );
  expect(screen.getByText('128').style.fontVariantNumeric).toBe('tabular-nums');
  expect(screen.getByText('345').style.fontVariantNumeric).toBe('');
});
