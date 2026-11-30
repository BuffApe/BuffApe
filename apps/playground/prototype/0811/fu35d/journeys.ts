import type { Action, State } from './store.ts';
export const journeys = [
  {
    key: 'save',
    base: 'preview',
    steps: [{ type: 'review' }, { type: 'confirm' }, { type: 'finish', outcome: 'ok' }],
  },
  {
    key: 'retry',
    base: 'preview',
    steps: [
      { type: 'review' },
      { type: 'confirm' },
      { type: 'finish', outcome: 'refused' },
      { type: 'retry' },
      { type: 'confirm' },
      { type: 'finish', outcome: 'ok' },
    ],
  },
  {
    key: 'snapshot',
    base: 'stale',
    steps: [{ type: 'openSnapshot' }, { type: 'snapshot' }, { type: 'record' }],
  },
] satisfies { key: string; base: State; steps: Action[] }[];
