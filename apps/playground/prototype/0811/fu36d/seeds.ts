import { act, type Level, type Store } from './store.ts';

export const states = [
  'auto',
  'guide',
  'review',
  'lead',
  'upgrade',
  'saved',
  'refused',
  'downgrade',
  'downgradeRefused',
] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  const settled = (level: Level): Store => ({
    committed: level,
    proposed: level,
    status: 'idle',
    operation: 0,
  });
  if (['auto', 'guide', 'review', 'lead'].includes(state)) return settled(state as Level);
  const down = state === 'downgrade' || state === 'downgradeRefused';
  const pending = act(settled(down ? 'auto' : 'guide'), {
    type: 'choose',
    level: down ? 'guide' : 'auto',
  });
  if (state === 'upgrade' || state === 'downgrade') return pending;
  return act(pending, { type: 'finish', operation: pending.operation, ok: state === 'saved' });
}
