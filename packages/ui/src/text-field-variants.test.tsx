import { extendTheme, scaleNative, themes, toNative } from '@buffcore/tokens';
import { cleanup, fireEvent, isInaccessible, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TextField } from './index.ts';
import { drawIn, resetMode } from './test/readable.ts';

const rgb = (hex: string) => {
  const color = Number.parseInt(hex.slice(1), 16);
  return `rgb(${color >> 16}, ${(color >> 8) & 255}, ${color & 255})`;
};

afterEach(() => {
  cleanup();
  resetMode();
});

const product = extendTheme(themes.neutral, {
  key: 'fields',
  label: 'Fields',
  border: { 'focus-ring-width': 4 },
});

it.each(['light', 'dark'] as const)('draws and labels both field variants in %s', (mode) => {
  const theme = toNative(product)[mode];
  drawIn('test', theme);
  render(
    <>
      <TextField variant="quiet" label="Search" value="" />
      <TextField variant="pill" label="Email" value="" />
    </>,
  );

  const quiet = screen.getByRole('textbox', { name: 'Search' });
  const label = screen.getByText('Search');
  expect(isInaccessible(label)).toBe(false);
  expect(label.style.position).toBe('absolute');
  expect(label.style.opacity).not.toBe('0');
  expect(getComputedStyle(label).color).toBe('rgba(0, 0, 0, 0)');
  expect(label.style.width).toBe('');
  expect(label.style.height).toBe('');
  expect(getComputedStyle(label).pointerEvents).toBe('none');
  expect(label.getAttribute('aria-hidden')).toBeNull();
  expect(label.tagName).toBe('LABEL');
  expect(label.getAttribute('for')).toBe(quiet.id);
  expect(quiet.style.borderTopWidth).toBe('0px');
  fireEvent.focus(quiet);
  expect(quiet.style.outlineColor).toBe(rgb(theme.color['focus-ring']));
  fireEvent.blur(quiet);
  expect(quiet.style.outlineWidth).toBe('0px');

  const pill = screen.getByRole('textbox', { name: 'Email' });
  expect(pill.style.borderTopLeftRadius).toBe(`${theme.radius['radius-pill']}px`);
  expect(pill.style.borderTopColor).toBe(rgb(theme.color['border-control']));
  fireEvent.focus(pill);
  expect(pill.style.borderTopColor).toBe(rgb(theme.color['brand-solid']));
  expect(pill.style.boxShadow).toBe(`0 0 0 4px ${theme.color['brand-tint-strong']}`);
  for (const field of [quiet, pill]) {
    expect(Number.parseFloat(field.style.minWidth)).toBeGreaterThanOrEqual(44);
    expect(Number.parseFloat(field.style.minHeight)).toBeGreaterThanOrEqual(44);
  }
});

it('clips a long quiet web label to its field and keeps the full accessible name', () => {
  const name = 'LongUnbrokenLabel'.repeat(30);
  render(
    <div style={{ width: 320 }}>
      <TextField variant="quiet" label={name} value="" />
    </div>,
  );
  const input = screen.getByRole('textbox', { name });
  const label = screen.getByText(name);
  expect(label.getAttribute('for')).toBe(input.id);
  expect(label.style.maxWidth).toBe('100%');
  expect(label.style.overflow).toBe('hidden');
  expect(isInaccessible(label)).toBe(false);
});

it.each(['quiet', 'pill'] as const)(
  'keeps the %s 44 px floor with a smaller product target',
  (variant) => {
    const compact = extendTheme(themes.neutral, {
      key: 'compact-fields',
      label: 'Compact fields',
      size: { target: 24 },
    });
    drawIn('small', scaleNative(toNative(compact).light, 0.75));
    render(<TextField variant={variant} label="Search" value="" />);
    const field = screen.getByRole('textbox', { name: 'Search' });
    expect(field.style.minWidth).toBe('44px');
    expect(field.style.minHeight).toBe('44px');
  },
);

it.each(['quiet', 'pill'] as const)('keeps the %s touch minimum at 0.75 scale', (variant) => {
  const theme = toNative(themes.neutral).light;
  drawIn('small', scaleNative(theme, 0.75));
  render(<TextField variant={variant} label="Search" value="" />);
  const field = screen.getByRole('textbox', { name: 'Search' });
  expect(field.style.minWidth).toBe(`${theme.size.target}px`);
  expect(field.style.minHeight).toBe(`${theme.size.target}px`);
});

it.each(['light', 'dark'] as const)('draws error and disabled variants in %s', (mode) => {
  const theme = toNative(themes.neutral)[mode];
  drawIn('test', theme);
  const { rerender } = render(
    <>
      <TextField variant="quiet" label="Search" value="" multiline rows={1} error="Enter a term" />
      <TextField variant="pill" label="Email" value="" error="Enter an email" />
    </>,
  );
  const quiet = screen.getByRole('textbox', { name: 'Search' });
  const pill = screen.getByRole('textbox', { name: 'Email' });
  expect(quiet.style.outlineColor).toBe(rgb(theme.color['error-solid']));
  expect(Number.parseFloat(quiet.style.minHeight)).toBeGreaterThanOrEqual(44);
  expect(pill.style.borderTopColor).toBe(rgb(theme.color['error-solid']));
  for (const field of [quiet, pill]) expect(field.getAttribute('aria-invalid')).toBe('true');

  rerender(
    <>
      <TextField variant="quiet" label="Search" value="Notes" disabled />
      <TextField variant="pill" label="Email" value="Ada" disabled />
    </>,
  );
  for (const field of [
    screen.getByRole('textbox', { name: 'Search' }),
    screen.getByRole('textbox', { name: 'Email' }),
  ]) {
    expect(field.getAttribute('aria-disabled')).toBe('true');
    expect(field.style.color).toBe(rgb(theme.color['text-disabled']));
  }
});
