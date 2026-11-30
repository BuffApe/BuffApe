import type { State } from './seeds.ts';
import type { Action } from './store.ts';

export const journeys = {
  success: {
    base: 'choice',
    steps: [
      { type: 'choose', id: 'pilot' },
      { type: 'settle', requestId: 'request-1', ok: true },
      { type: 'answer', id: 'pilot' },
    ],
  },
  retry: {
    base: 'failed',
    steps: [
      { type: 'choose', id: 'pilot' },
      { type: 'settle', requestId: 'request-2', ok: true },
    ],
  },
} satisfies Record<string, { base: State; steps: Action[] }>;
