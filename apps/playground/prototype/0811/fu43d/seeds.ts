import type { Store } from './store.ts';
export const states = [
  'missing',
  'desktop',
  'native',
  'wsl',
  'ready',
  'pending',
  'failed',
] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  return {
    readiness:
      state === 'ready'
        ? 'ready'
        : state === 'missing' || state === 'desktop'
          ? 'missing'
          : 'setup',
    desktopReported: state === 'desktop',
    path: state === 'wsl' ? 'wsl' : 'native',
    check: state === 'pending' ? 'pending' : state === 'failed' ? 'failed' : 'idle',
    savedChoice: 'codex',
    assigned: false,
  };
}
