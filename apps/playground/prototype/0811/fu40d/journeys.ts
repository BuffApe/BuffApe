import { type SavedState, seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journeys: { key: 'retry' | 'skip' | 'setup'; base: SavedState; steps: Action[] }[] = [
  {
    key: 'retry',
    base: 'command',
    steps: [
      { type: 'retry', id: 'sample-command' },
      { type: 'result', id: 'sample-command', attempt: 1, ok: false },
      { type: 'retry', id: 'sample-command' },
      { type: 'result', id: 'sample-command', attempt: 2, ok: true },
    ],
  },
  { key: 'skip', base: 'secret', steps: [{ type: 'continue', id: 'sample-secret' }] },
  {
    key: 'setup',
    base: 'setup',
    steps: [
      { type: 'retry', id: 'sample-setup' },
      { type: 'result', id: 'sample-setup', attempt: 1, ok: true },
    ],
  },
];
export function replay(j: (typeof journeys)[number], count: number) {
  return j.steps.slice(0, count).reduce(act, seed(j.base));
}
