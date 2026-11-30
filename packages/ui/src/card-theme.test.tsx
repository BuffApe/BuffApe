import { extendTheme, themes, toNative } from '@buffcore/tokens';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Banner, BigChoice, Chip, SettingRow, Text } from './index.ts';
import { drawIn, resetMode } from './test/readable.ts';

const custom = extendTheme(themes.neutral, {
  key: 'cards',
  label: 'Cards',
  font: { mono: ['Example Mono'] },
  color: {
    light: {
      'surface-card': '#f8f8f8',
      'border-hairline': '#aabbcc',
      'border-default': '#b2c3d4',
      'info-border': '#ccbbdd',
    },
  },
});

beforeEach(() => drawIn('cards-light', toNative(custom).light));
afterEach(() => {
  cleanup();
  resetMode();
});

it('draws mono Text with the custom font and keeps the variant and weight', () => {
  render(
    <Text mono variant="heading-2" weight="semibold">
      Example
    </Text>,
  );
  const text = screen.getByRole('heading', { level: 2, name: 'Example' });
  expect(text.style.fontFamily).toBe('"Example Mono", monospace');
  expect(text.style.fontSize).toBe(`${custom.fontSize['font-size-heading-2']}px`);
  expect(text.style.fontWeight).toBe(String(custom.weight['weight-semibold']));
  expect(text.hasAttribute('mono')).toBe(false);
});

describe('card surfaces', () => {
  const cardFill = 'rgb(248, 248, 248)';
  const hairline = 'rgb(170, 187, 204)';

  it('BigChoice takes its resting fill and edge from the theme', () => {
    render(<BigChoice icon="grid" title="Choose" />);
    const choice = screen.getByRole('button', { name: 'Choose' });
    expect(choice.style.backgroundColor).toBe(cardFill);
    expect(choice.style.borderTopColor).toBe(hairline);
  });

  it.each([false, true])(
    'SettingRow takes its fill and divider from the theme (pressable %s)',
    (pressable) => {
      render(
        <SettingRow testID="row" label="Language" onPress={pressable ? () => {} : undefined} />,
      );
      const row = screen.getByTestId('row');
      expect(row.style.backgroundColor).toBe(cardFill);
      expect(row.style.borderTopColor).toBe(hairline);
    },
  );

  it('Banner uses the card fill and keeps its tone edge and title ink', () => {
    render(<Banner title="Saved">Changes stay on this device.</Banner>);
    const banner = screen.getByRole('status');
    expect(banner.style.backgroundColor).toBe(cardFill);
    expect(banner.style.borderTopColor).toBe('rgb(204, 187, 221)');
    expect(screen.getByText('Saved').style.color).not.toBe(
      screen.getByText('Changes stay on this device.').style.color,
    );
  });

  it('Banners whose card fills and borders match in light mode restore their own tints and borders in dark mode', () => {
    const { light, dark } = toNative(custom);
    drawIn('cards-light', {
      ...light,
      color: { ...light.color, 'success-border': light.color['info-border'] },
    });
    const banners = () => (
      <>
        <Banner>Info</Banner>
        <Banner tone="success">Success</Banner>
      </>
    );
    const { rerender } = render(banners());
    const colors = () =>
      screen
        .getAllByRole('status')
        .map(({ style }) => [style.backgroundColor, style.borderTopColor]);
    expect(colors()).toEqual([
      [cardFill, 'rgb(204, 187, 221)'],
      [cardFill, 'rgb(204, 187, 221)'],
    ]);
    drawIn('cards-dark', dark);
    rerender(banners());
    const [info, success] = colors();
    expect(info?.[0]).not.toBe(cardFill);
    expect(info?.[0]).not.toBe(success?.[0]);
    expect(info?.[1]).not.toBe(success?.[1]);
  });

  it('a tinted Chip uses the card fill and keeps its tone edge while a solid Chip keeps its solid fill', () => {
    render(
      <>
        <Chip>Card</Chip>
        <Chip solid>Solid</Chip>
      </>,
    );
    const card = screen.getByText('Card').parentElement;
    expect(card?.style.backgroundColor).toBe(cardFill);
    expect(card?.style.borderTopColor).toBe('rgb(178, 195, 212)');
    expect(screen.getByText('Solid').parentElement?.style.backgroundColor).not.toBe(cardFill);
  });
});
