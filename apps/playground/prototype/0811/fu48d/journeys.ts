import { seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journey = {
  base: 'default' as const,
  steps: [
    { type: 'select', group: 'prototype', tab: 'console' },
    { type: 'select', group: 'agents', tab: 'chats' },
    { type: 'select', group: 'phone', tab: 'comments' },
    { type: 'sort', column: 'name' },
  ] satisfies Action[],
};
export function replay(count: number) {
  return journey.steps.slice(0, count).reduce(act, seed(journey.base));
}
