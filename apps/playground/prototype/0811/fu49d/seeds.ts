import type { Store } from './store.ts';
export const states = ['portrait', 'landscape', 'long', 'empty', 'console', 'desktop'] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  return {
    orientation: state === 'portrait' || state === 'long' ? 'portrait' : 'landscape',
    device: state === 'desktop' ? 'desktop' : 'tablet',
    scene: state === 'long' ? 'long' : state === 'empty' ? 'empty' : 'welcome',
    surface: state === 'console' ? 'console' : 'app',
    step: 1,
  };
}
