import { type SavedState, seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journeys: { key: 'recover' | 'return'; base: SavedState; steps: Action[] }[] = [
  {
    key: 'recover',
    base: 'unreachable',
    steps: [
      { type: 'retry' },
      { type: 'result', ok: false },
      { type: 'retry' },
      { type: 'result', ok: true },
      { type: 'viewer', open: true },
      { type: 'viewer', open: false },
    ],
  },
  {
    key: 'return',
    base: 'app',
    steps: [
      { type: 'screen', screen: 'welcome' },
      { type: 'focus', focus: 'console' },
      { type: 'focus', focus: 'app' },
    ],
  },
];
export function replay(journey: (typeof journeys)[number], count: number) {
  return journey.steps.slice(0, count).reduce(act, seed(journey.base));
}
