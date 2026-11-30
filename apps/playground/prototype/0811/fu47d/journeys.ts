import { type SavedState, seed } from './seeds.ts';
import { type Action, act, controls } from './store.ts';
export const journey = {
  base: 'setup' as SavedState,
  steps: controls.map((control): Action => ({ type: 'read', control })),
};
export function replay(at: number) {
  return journey.steps.slice(0, at).reduce(act, seed(journey.base));
}
