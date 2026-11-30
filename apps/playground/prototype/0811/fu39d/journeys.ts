import { type SavedState, seed } from './seeds.ts';
import { type Action, act } from './store.ts';
export const journeys: { key: 'prepare' | 'switch'; base: SavedState; steps: Action[] }[] = [
  {
    key: 'prepare',
    base: 'composer-empty',
    steps: [
      { type: 'select', id: 'C-102' },
      { type: 'prototype' },
      { type: 'sample-ready' },
      { type: 'back' },
      { type: 'draft', text: 'Build the approved sample.' },
      { type: 'code', change: 'C-102', version: 2 },
    ],
  },
  {
    key: 'switch',
    base: 'composer-ready',
    steps: [
      { type: 'draft', text: 'Build the approved sample.' },
      { type: 'select', id: 'C-102' },
      { type: 'code', change: 'C-101', version: 2 },
      { type: 'prototype' },
    ],
  },
];
export function replay(journey: (typeof journeys)[number], count: number) {
  return journey.steps.slice(0, count).reduce(act, seed(journey.base));
}
