import { themes, toNative } from '@buffcore/tokens';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ICONS } from './icons.ts';
import { DirectionProvider, Icon } from './index.ts';

afterEach(cleanup);

const theme = toNative(themes.neutral).light;

describe.each(['broadcast', 'grid', 'inbox', 'phone', 'zap'] as const)('%s icon', (name) => {
  it.each(['sm', 'md', 'lg'] as const)(
    'draws at the %s token size with a supplied name',
    (size) => {
      render(<Icon name={name} size={size} label={name} />);
      const icon = screen.getByRole('img', { name });
      expect(icon.getAttribute('width')).toBe(String(theme.size[`icon-${size}`]));
      expect(icon.getAttribute('height')).toBe(String(theme.size[`icon-${size}`]));
      expect(icon.getAttribute('viewBox')).toBe('0 0 24 24');
      expect(icon.getAttribute('stroke-width')).toBe('2');
      expect(icon.getAttribute('stroke-linecap')).toBe('round');
      expect(icon.getAttribute('stroke-linejoin')).toBe('round');
      expect(icon.getAttribute('fill')).toBe('none');
      expect(icon.getAttribute('stroke')).toBe(theme.color['text-strong']);
      expect([...icon.children].map((child) => child.tagName)).toEqual(
        ICONS[name].map(([tag]) => tag),
      );
    },
  );

  it('takes its color from the requested semantic token, with no path color override', () => {
    render(<Icon name={name} color="success-ink" label={name} />);
    expect(screen.getByRole('img', { name }).getAttribute('stroke')).toBe(
      theme.color['success-ink'],
    );
    for (const [, attrs] of ICONS[name]) {
      expect(attrs).not.toHaveProperty('stroke');
      expect(attrs).not.toHaveProperty('fill');
      expect(attrs).not.toHaveProperty('style');
    }
  });

  it('stays decorative without a label and does not mirror in RTL', () => {
    const { container } = render(
      <DirectionProvider dir="rtl">
        <Icon name={name} />
      </DirectionProvider>,
    );
    expect(screen.queryByRole('img')).toBeNull();
    const icon = container.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('data-style')).toBeNull();
  });
});
