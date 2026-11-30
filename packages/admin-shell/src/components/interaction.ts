// Interaction state for components styled inline: hover, press and keyboard focus, and the focus ring.
import { type CSSProperties, type FocusEvent, useState } from 'react';

export interface InteractionState {
  hover: boolean;
  pressed: boolean;
  focus: boolean;
}

/** Hover, press and keyboard focus, for components styled inline. */
export function useInteraction() {
  const [state, set] = useState<InteractionState>({ hover: false, pressed: false, focus: false });
  const handlers = {
    onPointerEnter: () => set((p) => ({ ...p, hover: true })),
    onPointerLeave: () => set((p) => ({ ...p, hover: false, pressed: false })),
    onPointerDown: () => set((p) => ({ ...p, pressed: true })),
    onPointerUp: () => set((p) => ({ ...p, pressed: false })),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      let visible = true;
      try {
        visible = e.currentTarget.matches(':focus-visible');
      } catch {
        // older engines: treat every focus as visible
      }
      set((p) => ({ ...p, focus: visible }));
    },
    onBlur: () => set((p) => ({ ...p, focus: false })),
  };
  return [state, handlers] as const;
}

export const focusRing = (on: boolean): CSSProperties =>
  on
    ? {
        outline: 'var(--focus-ring-width) solid var(--focus-ring)',
        outlineOffset: 'var(--focus-ring-gap)',
      }
    : { outline: 'none' };
