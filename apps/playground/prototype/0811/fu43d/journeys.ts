import { type SavedState, seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journeys: { key: string; base: SavedState; steps: Action[] }[] = [
  {
    key: 'native',
    base: 'native',
    steps: [
      { type: 'recheck' },
      { type: 'result', ready: false },
      { type: 'recheck' },
      { type: 'result', ready: true },
      { type: 'assign' },
    ],
  },
  {
    key: 'wsl',
    base: 'desktop',
    steps: [
      { type: 'path', value: 'wsl' },
      { type: 'recheck' },
      { type: 'result', ready: true },
      { type: 'assign' },
    ],
  },
];
export function replay(index: number, at: number) {
  const journey = journeys[index];
  if (!journey) throw new Error('Unknown sample journey');
  return journey.steps.slice(0, at).reduce(act, seed(journey.base));
}
