import type { Store } from './store.ts';
export const states = ['warning', 'review'] as const;
export type SavedState = (typeof states)[number];
export const seed = (screen: SavedState): Store => ({ screen });
