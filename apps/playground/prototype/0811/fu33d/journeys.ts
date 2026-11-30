import type { Action } from './store.ts';
export const journey = {
  base: 'headings' as const,
  steps: [
    { type: 'show', state: 'table' },
    { type: 'show', state: 'long' },
    { type: 'show', state: 'malicious' },
  ] satisfies Action[],
};
