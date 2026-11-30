import { fingerprint, proof, type State, type Store } from './store.ts';
export type SavedState = State | 'snapshot';
export const states: SavedState[] = [
  'preview',
  'reviewed',
  'changed',
  'saving',
  'refused',
  'retry',
  'unknown',
  'stale',
  'saved',
  'snapshot',
];
export function seed(state: SavedState): Store {
  if (state === 'snapshot') return { ...seed('stale'), screen: 'snapshot' };
  const store: Store = {
    state,
    revision: state === 'changed' || state === 'stale' ? 2 : 1,
    selected: ['theme', 'view', 'old'],
    snapshot: '',
    recorded: false,
    screen: 'save',
  };
  store.snapshot = fingerprint({ ...store, revision: 1 });
  if (['reviewed', 'saving', 'refused', 'retry', 'stale', 'saved'].includes(state)) {
    store.reviewed = proof(store);
  }
  if (['stale', 'saved'].includes(state)) store.saved = proof(store);
  return store;
}
