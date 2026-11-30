import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { UnistylesRuntime } from 'react-native-unistyles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, Sheet, useReducedMotion } from './index.ts';
import { setReducedMotion } from './vitest/media.ts';

// React Native Web's Modal, recording how it would appear (jsdom runs no animations).
vi.mock('react-native', async (load) => ({
  ...((await load()) as object),
  Modal: ({ animationType, children }: { animationType: string; children: ReactNode }) => (
    <div data-testid="modal" data-animation={animationType}>
      {children}
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  act(() => setReducedMotion(false));
});

describe('useReducedMotion', () => {
  it("follows the system's setting as it changes", async () => {
    const { result } = renderHook(() => useReducedMotion());
    await act(async () => undefined); // the system's first answer
    expect(result.current).toBe(false);
    act(() => setReducedMotion(true));
    expect(result.current).toBe(true);
    act(() => setReducedMotion(false));
    expect(result.current).toBe(false);
  });

  it("is true when the theme's motion is off", () => {
    const off = (on: number) =>
      UnistylesRuntime.updateTheme('neutral-light', (t) => ({
        ...t,
        interaction: { ...t.interaction, 'motion-distance': on },
      }));
    off(0);
    expect(renderHook(() => useReducedMotion()).result.current).toBe(true);
    off(1);
  });
});

describe('BuffCore moves only when it may', () => {
  it('a sheet fades in, or under reduced motion simply appears', () => {
    const { rerender } = render(<Sheet title="Pick one" />);
    expect(screen.getByTestId('modal').dataset.animation).toBe('fade');
    act(() => setReducedMotion(true));
    rerender(<Sheet title="Pick one" />);
    expect(screen.getByTestId('modal').dataset.animation).toBe('none');
  });

  it('a pressed button shrinks a little, and not under reduced motion', () => {
    const pressed = () => {
      const button = screen.getByRole('button', { name: 'Save' });
      fireEvent.keyDown(button, { key: 'Enter' }); // pressed until the key comes up
      return button.style.transform;
    };
    render(<Button>Save</Button>);
    expect(pressed()).toContain('scale(0.98)');
    cleanup();
    act(() => setReducedMotion(true));
    render(<Button>Save</Button>);
    expect(pressed()).toBe('');
  });
});
