import { seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journey = { base: 'warning' as const, steps: ['review', 'back'] as Action[] };
export const replay = (at: number) => journey.steps.slice(0, at).reduce(act, seed(journey.base));
