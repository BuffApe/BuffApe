import { type SavedState, seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journeys: { key: string; base: SavedState; steps: Action[] }[] = [
  {
    key: 'edit',
    base: 'ready',
    steps: [
      { type: 'address', value: 'new-notes.example.test' },
      { type: 'review' },
      { type: 'decide' },
    ],
  },
  {
    key: 'blocked',
    base: 'destination-only',
    steps: [
      { type: 'address', value: 'notes.example.test' },
      { type: 'review' },
      { type: 'decide' },
    ],
  },
];
export function replay(j: (typeof journeys)[number], count: number) {
  return j.steps.slice(0, count).reduce(act, seed(j.base));
}
