import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { stepState } from './step-state.ts';
import { usePrototypeRecord } from './usePrototypeRecord.ts';
import type { ReviewedSave } from './useReviewedSave.ts';

it.each([undefined, 'saved', 'preview'] as const)(
  'keeps invalid existing content drafted with review %s, then accepts corrected facts',
  (phase) => {
    const file = 'plan/structure.md';
    const review = phase && { phase, files: [file], candidates: [file], other: [] };
    const invalid = stepState('structure', [], review, true, false);
    expect(invalid.progress).toBe('drafted');
    expect(invalid.saved).toBe(false);
    expect(invalid.review).toBe(phase === 'preview' ? review : undefined);
    const corrected = stepState('structure', [], undefined, true, true);
    expect(corrected.progress).toBe('saved');
    expect(corrected.saved).toBe(true);
    expect(stepState('structure', [], undefined, false, false).progress).toBe('not-started');
  },
);

it('uses one step × phase × left-out × protected table, including the Record door', async () => {
  const steps = [
    { step: 'brief', own: 'plan/brief.md', poll: true },
    { step: 'plan', own: 'plan/roadmap.md', poll: true },
    { step: 'journeys', own: 'plan/journeys.md', poll: true },
    { step: 'structure', own: 'plan/structure.md', poll: true },
    { step: 'brand', own: 'design/theme.ts', poll: false },
    { step: 'prototype', own: 'prototype/notes.tsx', poll: false },
    { step: 'prototype', own: 'prototype/versions/C-001.json', poll: false },
    { step: 'build', own: undefined, poll: false },
    { step: 'release', own: undefined, poll: false },
  ] as const;
  // [phase, saved with no own files left, card with own files left, poll reopens]
  const phases: [ReviewedSave['phase'], boolean, boolean, boolean][] = [
    ['loading', false, true, false],
    ['preview', false, true, false],
    ['changed', false, true, false],
    ['saving', false, true, false],
    ['refused', false, true, false],
    ['unknown', false, true, false],
    ['saved', true, false, true],
    ['recovery', false, true, false],
  ];
  for (const { step, own, poll } of steps) {
    for (const [phase, saved, partialCard, reopen] of phases) {
      for (const left of ['none', 'personal', 'own', 'protected'] as const) {
        const path = own ?? 'outside.md';
        const ownLeft = !!own && (left === 'own' || left === 'protected');
        const review = {
          phase,
          files: ownLeft ? ['selected.md'] : [path],
          candidates: left === 'protected' ? [] : [path, 'selected.md'],
          other: left === 'none' ? [] : [left === 'personal' ? 'friction.md' : path],
        };
        const result = stepState(step, undefined, review);
        expect(
          {
            card: !!result.review,
            saved: result.saved,
            blocked: result.blocked,
            reopen: result.reopen,
          },
          `${step}/${path}/${phase}/${left}`,
        ).toEqual({
          card: ownLeft ? partialCard : true,
          saved: ownLeft ? false : saved,
          blocked: ownLeft && left === 'protected',
          reopen: poll && ownLeft && reopen,
        });
      }
    }
    for (const phase of [undefined, 'preview', 'changed', 'saved'] as const) {
      const review = phase && {
        phase,
        files: [],
        candidates: ['friction.md'],
        other: ['friction.md'],
      };
      const result = stepState(step, [], review);
      // Brand's own list offering none is clean, like a polled step's.
      const none = poll || (step === 'brand' && !!phase);
      expect(result.saved, `${step}/empty/${phase}`).toBe(none || phase === 'saved');
      expect(!!result.review).toBe(!!phase && !none);
      expect(result.reopen).toBe(false);
    }
    if (poll && own) {
      const review = { phase: 'saved' as const, files: [own], candidates: [own], other: [] };
      expect(stepState(step, [own], review).reopen).toBe(true);
      expect(stepState(step, ['friction.md'], review).reopen).toBe(false);
    }
  }
  // The Record controller must consume that table, rather than only testing the pure helper.
  const own = 'prototype/notes.tsx';
  const kept = 'prototype/data.json';
  const partial = {
    ok: false,
    preview: [kept],
    candidates: [own, kept],
    other: [own],
    fingerprint: 'partial',
  };
  const post = vi
    .fn()
    .mockResolvedValueOnce({ ...partial, preview: [own, kept], other: [] })
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce({ ok: true, files: [kept], other: [own], commit: 'partial' });
  const actions = studioActions(post);
  const run = vi.spyOn(actions, 'run');
  const wrapper = ({ children }: { children: ReactNode }) => <LoopLocale>{children}</LoopLocale>;
  const hook = renderHook(() => usePrototypeRecord(actions, 'C-001', undefined), { wrapper });
  await act(async () => hook.result.current.record());
  await act(async () => hook.result.current.result.review?.toggle(own));
  await act(async () => hook.result.current.result.review?.confirm());
  expect(hook.result.current.result.review).toBeUndefined();
  expect(hook.result.current.result.saved).toBe(false);
  expect(run).not.toHaveBeenCalled();
});
