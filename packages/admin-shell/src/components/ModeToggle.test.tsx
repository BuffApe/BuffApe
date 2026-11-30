import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Prefs, PrefsContext } from '../admin-context.ts';
import { renderIn } from '../test/helpers.tsx';
import { AppearanceControl, ModeToggle } from './ModeToggle.tsx';

describe('ModeToggle', () => {
  afterEach(() => document.documentElement.removeAttribute('data-mode'));

  it('names both sides and marks the one that is showing', () => {
    renderIn(<ModeToggle mode="dark" onChange={() => undefined} />);
    expect(screen.getByRole('group', { name: 'Appearance' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('picks light or dark in one tap', () => {
    const onChange = vi.fn();
    renderIn(<ModeToggle mode="light" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(onChange.mock.calls).toEqual([['dark'], ['light']]);
  });

  it('shows contrast on the light side and system on the side the provider chose', () => {
    const contrast = renderIn(<ModeToggle mode="contrast" onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')).toBe('true');
    contrast.unmount();
    document.documentElement.dataset.mode = 'dark';
    renderIn(<ModeToggle mode="system" onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('AppearanceControl shows the console toggle only inside the console', () => {
    const { container } = renderIn(<AppearanceControl />);
    expect(container.querySelector('fieldset')).toBeNull();
    const prefs = {
      mode: 'dark',
      setMode: vi.fn(),
    } as unknown as Prefs;
    renderIn(
      <PrefsContext.Provider value={prefs}>
        <AppearanceControl />
      </PrefsContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(prefs.setMode).toHaveBeenCalledWith('light');
  });
});
