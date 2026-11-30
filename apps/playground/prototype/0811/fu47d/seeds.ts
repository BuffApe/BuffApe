import type { Store } from './store.ts';
export const states = ['setup', 'rights', 'unknown'] as const;
export type SavedState = (typeof states)[number];
export function seed(live: SavedState): Store {
  return { live, reading: null };
}
