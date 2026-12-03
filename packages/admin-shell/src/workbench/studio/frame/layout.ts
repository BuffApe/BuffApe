// How the frame lays out for the width it has, and the real mode the page is drawn in.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useNarrow } from '../../../use-narrow.ts';
import type { FrameLayout } from '../types.ts';

export { usePageDarkMode as useDarkMode } from '../../../appearance.ts';

/** Below this the frame is one column with the regions as tabs (a phone). */
export const NARROW_BELOW = 760;
/** Below this the rail folds to its icons; the agent's panel stays (a small laptop, 1024). */
export const WIDE_FROM = 1200;

export const layoutFor = (width: number): FrameLayout =>
  width < NARROW_BELOW ? 'narrow' : width < WIDE_FROM ? 'mid' : 'wide';

/** Follow the element's width, with a phone viewport fallback for the Prototype frame. */
export function useLayout(forced?: FrameLayout, viewportFallback = false) {
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<FrameLayout>();
  const phone = useNarrow(NARROW_BELOW);
  useEffect(() => {
    const el = ref.current;
    if (forced || !el || typeof ResizeObserver === 'undefined') return;
    const read = () => setMeasured(layoutFor(el.clientWidth));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [forced]);
  const known = forced ?? measured;
  return { ref, layout: known ?? (viewportFallback && phone ? 'narrow' : 'wide'), known: !!known };
}

export const PrototypeFrameNarrow = createContext<boolean | undefined>(undefined);
/** Shows one of the frame's panes on a phone-wide studio (the agent's, for the page's Changes). */
export const StudioPaneContext = createContext<((pane: 'page' | 'agent') => void) | undefined>(
  undefined,
);

export function usePrototypeNarrow() {
  const viewport = useNarrow(NARROW_BELOW);
  return useContext(PrototypeFrameNarrow) ?? viewport;
}

/**
 * The mode a scene page was asked to draw in: its "mode" query (read before anything is drawn, so a
 * framed app starts in the right look), else what the page set on <html>, else none.
 */
export function pageMode(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const asked = new URLSearchParams(globalThis.location?.search ?? '').get('mode');
  return asked ?? document.documentElement.getAttribute('data-mode') ?? undefined;
}
