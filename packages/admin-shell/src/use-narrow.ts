// Whether the window is narrower than a width, kept current through `matchMedia`. In a test with
// no `matchMedia` it is never narrow, so the wide layout is what a plain render shows.
import { useCallback, useSyncExternalStore } from 'react';

export const PHONE_BELOW = 640;
const serverNarrow = () => false;

export function useNarrow(max: number): boolean {
  const query = `(max-width: ${max - 1}px)`;
  const subscribe = useCallback(
    (update: () => void) => {
      const list = globalThis.matchMedia?.(query);
      list?.addEventListener('change', update);
      return () => list?.removeEventListener('change', update);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => globalThis.matchMedia?.(query).matches ?? false,
    serverNarrow,
  );
}
