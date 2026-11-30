import { act, type Store } from './store.ts';

export const states = [
  'idle',
  'unsaved',
  'serversNeeded',
  'running',
  'stopped',
  'failed',
  'passed',
  'stale',
  'otherCheckout',
  'recorded',
] as const;
export type SavedState = (typeof states)[number];
export const failedScenes = ['notes-empty', 'notes-long'];
export function seed(state: SavedState): Store {
  const base: Store = {
    source: { checkout: 'drawing/notes', commit: 'sample-a' },
    dirty: false,
    servers: true,
    status: 'idle',
    operation: 0,
    failedScenes: [],
  };
  if (state === 'idle') return base;
  if (state === 'unsaved') return act(base, { type: 'edit' });
  if (state === 'serversNeeded') return act({ ...base, servers: false }, { type: 'snapshot' });
  const running = act(base, { type: 'snapshot' });
  if (state === 'running') return running;
  if (state === 'stopped') return act(running, { type: 'stop' });
  const finished = act(running, {
    type: 'finish',
    operation: running.operation,
    failedScenes: state === 'failed' ? failedScenes : [],
  });
  if (state === 'stale') return { ...finished, source: { ...base.source, commit: 'sample-b' } };
  if (state === 'otherCheckout')
    return { ...finished, proof: { ...base.source, checkout: 'drawing/other' } };
  return state === 'recorded' ? act(finished, { type: 'record' }) : finished;
}
