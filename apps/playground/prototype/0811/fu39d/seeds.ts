import type { Store } from './store.ts';
export const states = [
  'no-change',
  'missing',
  'unapproved',
  'ready',
  'unknown',
  'old-version',
  'composer-empty',
  'composer-ready',
] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  const prototype =
    state === 'unknown'
      ? 'unknown'
      : state === 'missing'
        ? null
        : {
            version: 2,
            approvedVersion: state === 'unapproved' ? null : state === 'old-version' ? 1 : 2,
          };
  return {
    changes: [
      { id: 'C-101', title: 'welcome', prototype },
      { id: 'C-102', title: 'details', prototype: null },
    ],
    selected: state === 'no-change' || state === 'composer-empty' ? null : 'C-101',
    page: 'work',
    composer: state === 'composer-empty' || state === 'composer-ready',
    draft: '',
    queued: null,
  };
}
