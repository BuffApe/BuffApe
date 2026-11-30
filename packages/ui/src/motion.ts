import { useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { useTheme } from './theme.ts';

// The system's reduced-motion setting, asked once for the whole app and followed as it changes.
// On the web the browser answers at once (matchMedia); on a device the answer comes a moment
// later, and until then nothing moves.
let reduced: boolean | undefined;
let asked = false;
const listeners = new Set<() => void>();

function current(): boolean {
  if (reduced === undefined) {
    const media =
      Platform.OS === 'web' ? globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') : null;
    reduced = media ? media.matches : true;
  }
  return reduced;
}

function set(on: boolean) {
  if (on === reduced) return;
  reduced = on;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (!asked) {
    asked = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(set);
    AccessibilityInfo.addEventListener('reduceMotionChanged', set);
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * True when nothing should move: the system asks for reduced motion, or the theme's motion is
 * off (`motion-distance` 0). Every animation asks it first; things then appear in place.
 */
export function useReducedMotion(): boolean {
  const system = useSyncExternalStore(subscribe, current, current);
  const still = useTheme().interaction['motion-distance'] === 0;
  return system || still;
}
