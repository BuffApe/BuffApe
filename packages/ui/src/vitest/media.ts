/**
 * `matchMedia` for jsdom, which has none: a browser with no preferences (light, motion allowed).
 * Loaded before anything else (setup file), since React Native Web asks once, when it loads.
 * `setReducedMotion(true)` stands for a person who turns reduced motion on.
 */
type Listener = (event: { matches: boolean }) => void;

const reduce = { matches: false, listeners: new Set<Listener>() };

globalThis.matchMedia = ((query: string) => {
  const motion = query.includes('prefers-reduced-motion');
  return {
    media: query,
    get matches() {
      return motion && reduce.matches;
    },
    addEventListener: (_: string, listener: Listener) => motion && reduce.listeners.add(listener),
    removeEventListener: (_: string, listener: Listener) => reduce.listeners.delete(listener),
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  };
}) as unknown as typeof globalThis.matchMedia;

export function setReducedMotion(on: boolean): void {
  reduce.matches = on;
  for (const listener of reduce.listeners) listener({ matches: on });
}
