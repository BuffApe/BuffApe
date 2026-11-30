import { seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journey: { base: 'portrait'; steps: Action[] } = {
  base: 'portrait',
  steps: [
    { type: 'rotate', value: 'landscape' },
    { type: 'scene', value: 'long' },
    { type: 'surface', value: 'console' },
    { type: 'device', value: 'desktop' },
    { type: 'device', value: 'tablet' },
    { type: 'scene', value: 'empty' },
    { type: 'rotate', value: 'portrait' },
  ],
};
export function replay(count: number) {
  return journey.steps.slice(0, count).reduce(act, seed(journey.base));
}
