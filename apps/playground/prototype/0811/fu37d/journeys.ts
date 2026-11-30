import type { SavedState } from './seeds.ts';
import { failedScenes } from './seeds.ts';
import { type Action, act, type Store } from './store.ts';

type Step = Exclude<Action, { type: 'finish' }> | { type: 'finish'; failedScenes: string[] };
export const journeys = [
  {
    key: 'record',
    base: 'unsaved',
    steps: [
      { type: 'save' },
      { type: 'snapshot' },
      { type: 'finish', failedScenes: [] },
      { type: 'record' },
    ],
  },
  {
    key: 'retry',
    base: 'serversNeeded',
    steps: [
      { type: 'servers', ready: true },
      { type: 'snapshot' },
      { type: 'finish', failedScenes },
      { type: 'snapshot' },
      { type: 'finish', failedScenes: [] },
      { type: 'record' },
    ],
  },
  {
    key: 'stop',
    base: 'running',
    steps: [
      { type: 'stop' },
      { type: 'snapshot' },
      { type: 'finish', failedScenes: [] },
      { type: 'record' },
    ],
  },
] satisfies { key: string; base: SavedState; steps: Step[] }[];
export function play(s: Store, step: Step): Store {
  return act(s, step.type === 'finish' ? { ...step, operation: s.operation } : step);
}
