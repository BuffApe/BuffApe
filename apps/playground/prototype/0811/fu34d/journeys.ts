import type { Action } from './store.ts';
export const journey = {
  base: 'closed' as const,
  steps: [{ type: 'change' }, { type: 'journey' }] satisfies Action[],
};
