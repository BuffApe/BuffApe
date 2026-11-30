import type { AutoChoice } from '@buffcore/contracts/workbench';
import { afterEach, expect, it } from 'vitest';
import { readAutoChoices, recordAutoChoice } from './commands/ui/autopilot-records.ts';
import { boundaryFixture, viewer } from './test/approval-boundary-fixture.ts';
import { at, cleanup } from './test/milestone-fixture.ts';
import { header, message } from './test/milestone-refusal-fixture.ts';

afterEach(cleanup);
const steps = ['brief', 'plan', 'journeys', 'structure', 'brand', 'prototype', 'merge'] as const;
function choice(step: AutoChoice['step']): AutoChoice {
  return {
    step,
    change: 'C-001',
    agent: 'claude',
    by: viewer.email,
    at,
    commit: 'a'.repeat(40),
    ...(step === 'merge' ? { revert: `git revert ${'b'.repeat(40)}` } : {}),
  };
}
it.each(steps)('guards every change-bound %s choice at the writer', (step) => {
  const f = boundaryFixture();
  const value = choice(step);
  recordAutoChoice(f.root, value);
  expect(readAutoChoices(f.root)).toEqual([value]);
  header(f.root, 'milestone: M-001');
  expect(() => recordAutoChoice(f.root, value)).toThrow(message);
  expect(readAutoChoices(f.root)).toEqual([value]);
});
it.each(['merge', 'post-merge'])('refuses choice recording after the %s await', async () => {
  const f = boundaryFixture();
  await Promise.resolve().then(() => header(f.root, 'milestone: M-001'));
  expect(() => recordAutoChoice(f.root, choice('merge'))).toThrow(message);
  expect(readAutoChoices(f.root)).toEqual([]);
});
it('preserves choices without a change in a keyed plan', () => {
  const f = boundaryFixture();
  header(f.root, 'milestone: M-001');
  const { change: _change, ...value } = choice('brand');
  recordAutoChoice(f.root, value);
  expect(readAutoChoices(f.root)).toEqual([value]);
});
