import { type FontSource, useFonts } from 'expo-font';
import { type ReactNode, useEffect, useState } from 'react';
import { useIntlReady } from './intl-ready.ts';

/** Font files by family name, the names a theme's `font` families use. */
export type Fonts = Record<string, FontSource>;

const NONE: Fonts = {};
const PROTOTYPE_FONT_WAIT = 15_000;

/**
 * Load the product's fonts with expo-font (font files on native, `@font-face` CSS on the web).
 * True once they are loaded or loading fails. On failure, `onError` reports why.
 */
export function useShellFonts(fonts: Fonts | undefined, onError: (error: Error) => void): boolean {
  const [loaded, error] = useFonts(fonts ?? NONE);
  useEffect(() => {
    if (error) onError(error);
  }, [error, onError]);
  return loaded || error !== null;
}

/** Prototype routes skip the shell's providers but still need the same fonts before they draw. */
export function prototypeFonts(fonts: Fonts | undefined, intl: Promise<void> | undefined) {
  return function PrototypeFonts({ children }: { children: ReactNode }) {
    const ready = useShellFonts(fonts, console.warn);
    const intlReady = useIntlReady(intl);
    const [timedOut, setTimedOut] = useState(false);
    useEffect(() => {
      if (ready || timedOut) return;
      const timer = setTimeout(() => setTimedOut(true), PROTOTYPE_FONT_WAIT);
      return () => clearTimeout(timer);
    }, [ready, timedOut]);
    return intlReady && (ready || timedOut) ? children : null;
  };
}
