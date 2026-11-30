import { expect, it } from 'vitest';
import { assistantScenes } from '../../prototype/assistant.ts';
import { personStoppedPlan } from '../../prototype/data/assistant.ts';

it('draws the plan stopped by the person with later steps not run', () => {
  expect(assistantScenes.find((s) => s.key === 'assistant-person-stopped')?.props).toMatchObject({
    stage: 'stopped',
    plan: personStoppedPlan,
  });
  expect(personStoppedPlan.steps.map((s) => s.state)).toEqual([
    'done',
    'not-run',
    'not-run',
    'not-run',
  ]);
});
