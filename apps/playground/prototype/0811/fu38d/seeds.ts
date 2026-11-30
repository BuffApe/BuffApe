import type { Store } from './store.ts';
export const states = ['missing', 'ready', 'loading', 'unreachable', 'app', 'viewer'] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  return {
    focus: state === 'app' ? 'app' : 'console',
    appScreen: 'details',
    console:
      state === 'missing'
        ? { kind: 'missing' }
        : {
            kind: state === 'loading' || state === 'unreachable' ? state : 'ready',
            scene: 'cedar-console-overview',
          },
    viewer: state === 'viewer',
  };
}
