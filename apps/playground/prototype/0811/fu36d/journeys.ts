import type { SavedState } from './seeds.ts';
import { type Action, act, type Store } from './store.ts';

type Step = Exclude<Action, { type: 'finish' }> | { type: 'finish'; ok: boolean };
export const journeys = [
  {
    key: 'upgrade',
    base: 'guide',
    steps: [
      { type: 'choose', level: 'auto' },
      { type: 'finish', ok: true },
    ],
  },
  {
    key: 'refusal',
    base: 'guide',
    steps: [
      { type: 'choose', level: 'auto' },
      { type: 'finish', ok: false },
      { type: 'retry' },
      { type: 'finish', ok: true },
    ],
  },
  {
    key: 'downgrade',
    base: 'auto',
    steps: [
      { type: 'choose', level: 'guide' },
      { type: 'finish', ok: false },
      { type: 'retry' },
      { type: 'finish', ok: true },
    ],
  },
] satisfies { key: string; base: SavedState; steps: Step[] }[];
export function play(store: Store, step: Step): Store {
  return act(store, step.type === 'finish' ? { ...step, operation: store.operation } : step);
}
