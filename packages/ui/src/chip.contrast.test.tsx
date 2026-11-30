// Every Chip in every mode of every starter theme is readable: each word on its own fill (the
// repository's one contrast helper, `test/readable.ts`), and the label of a solid chip is the
// tone's on-solid color. A Chip has no disabled state. The stand-in draws each style where it
// is; real Unistyles on the web shares one class between styles that come out the same in the
// theme drawn first, which the one-scene snapshot of `design-ui-chip` checks (a theme whose
// ink and on-solid colors match in light read the ink on the solid fill in dark).
import { extendTheme, type NativeTheme, themes, toNative } from '@buffcore/tokens';
import { cleanup, render } from '@testing-library/react';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { Chip, type Tone } from './index.ts';
import { drawIn, everyMode, resetMode, unreadable } from './test/readable.ts';
import { drawn } from './vitest/unistyles.ts';

afterEach(cleanup);
afterAll(resetMode);

const TONES: Tone[] = ['neutral', 'brand', 'success', 'attention', 'error', 'info', 'not-started'];

// Light ink and on-solid colors that match, as a dark-text-on-yellow brand has them.
const twin = extendTheme(themes.neutral, {
  key: 'twin',
  label: 'Twin',
  color: {
    light: { 'brand-solid': '#ffc83d', 'brand-on-solid': '#111214', 'brand-ink': '#111214' },
    dark: { 'brand-solid': '#ffc83d', 'brand-on-solid': '#121212', 'brand-ink': '#ffd466' },
  },
});
const modes = (): [string, NativeTheme][] => [
  ...everyMode(),
  ...Object.entries(toNative(twin) as unknown as Record<string, NativeTheme>).map(
    ([mode, values]): [string, NativeTheme] => [`twin-${mode}`, values],
  ),
];

function Gallery() {
  return (
    <>
      {TONES.flatMap((tone) =>
        [false, true].flatMap((solid) =>
          (['md', 'sm'] as const).map((size) => (
            <div key={`${tone}-${solid}-${size}`}>
              <Chip tone={tone} solid={solid} size={size}>
                Word
              </Chip>
              <Chip tone={tone} solid={solid} size={size} icon="tag">
                Tagged
              </Chip>
            </div>
          )),
        ),
      )}
    </>
  );
}

describe('Chip contrast', () => {
  it.each(modes())('every tone, tint and solid, with and without an icon: %s', (name, values) => {
    drawIn(name, values);
    const { container } = render(<Gallery />);
    expect(container.querySelectorAll('span, div').length).toBeGreaterThan(0);
    expect(unreadable(container, values)).toEqual([]);
  });

  it.each(modes())(
    'a solid label is the on-solid color, a tint label the ink: %s',
    (name, values) => {
      drawIn(name, values);
      const rgb = (hex: string) =>
        `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
      for (const tone of TONES) {
        const key = tone === 'neutral' ? 'text' : tone;
        const on = tone === 'neutral' ? 'text-inverse' : `${key}-on-solid`;
        const ink = tone === 'neutral' ? 'text-body' : `${key}-ink`;
        const { getByText, unmount } = render(
          <>
            <Chip tone={tone} solid>
              Solid
            </Chip>
            <Chip tone={tone}>Tint</Chip>
          </>,
        );
        const colors = values.color as unknown as Record<string, string>;
        expect(getByText('Solid').style.color).toBe(rgb(colors[on] as string));
        expect(getByText('Tint').style.color).toBe(rgb(colors[ink] as string));
        unmount();
      }
    },
  );
});

describe('Chip styles', () => {
  it('hold no theme color: the web shares one class between styles that come out the same', () => {
    const twinLight = modes().find(([name]) => name === 'twin-light') as [string, NativeTheme];
    drawIn(...twinLight);
    drawn.length = 0;
    render(
      <>
        <Chip tone="brand">Tint</Chip>
        <Chip tone="brand" solid>
          Solid
        </Chip>
      </>,
    );
    const colors = ['color', 'backgroundColor', 'borderColor'];
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.flatMap((style) => Object.keys(style).filter((k) => colors.includes(k)))).toEqual(
      [],
    );
  });
});
