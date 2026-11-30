import { extendTheme, themes, toNative } from '@buffcore/tokens';
import { isInaccessible, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { Text } from './Text.tsx';
import { TextField } from './TextField.tsx';
import { drawIn, resetMode } from './test/readable.ts';
import { drawn } from './vitest/unistyles.ts';

const nativeText = vi.hoisted(() => vi.fn());

vi.mock('react-native', async (load) => {
  const native = await load<typeof import('react-native')>();
  return {
    ...native,
    Platform: { ...native.Platform, OS: 'android' },
    Text: (props: ComponentProps<typeof native.Text>) => {
      nativeText(props);
      return <native.Text {...props} />;
    },
  };
});

afterEach(resetMode);

it('keeps the quiet label exposed and naturally sized on Android with a zero-width hairline', () => {
  const theme = extendTheme(themes.neutral, {
    key: 'zero-hairline',
    label: 'Zero hairline',
    border: { 'border-width-hairline': 0 },
  });
  drawIn('zero-hairline', toNative(theme).light);
  const start = drawn.length;
  render(<TextField variant="quiet" label="Search" value="" />);
  const labelStyle = drawn.slice(start).find((style) => style.position === 'absolute');
  expect(labelStyle).not.toHaveProperty('width');
  expect(labelStyle).not.toHaveProperty('height');
  expect(labelStyle).not.toHaveProperty('overflow');
  expect(labelStyle?.opacity ?? 1).toBeGreaterThan(0);
  expect(labelStyle?.display).not.toBe('none');
  expect(labelStyle?.color).toBe('transparent');
  expect(nativeText).toHaveBeenCalledWith(
    expect.objectContaining({ accessible: true, children: 'Search' }),
  );
  expect(isInaccessible(screen.getByText('Search'))).toBe(false);
  expect(screen.getByRole('textbox', { name: 'Search' })).toBeTruthy();
});

it('sets the native font variant only for tabular digits', () => {
  render(<Text tabular>128</Text>);
  expect(drawn.at(-1)).toMatchObject({ fontVariant: ['tabular-nums'] });
  render(<Text>345</Text>);
  expect(drawn.at(-1)).not.toHaveProperty('fontVariant');
});
