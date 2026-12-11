// A read that answers `work` unknown (a late or failed Git read) keeps the last Autopilot choices on
// screen; only a read with `work` known changes them. The held choices are display only.
import type { AutoChoice, StudioState } from '@buffcore/contracts/workbench';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const choice: AutoChoice = {
  step: 'merge',
  change: 'C-001',
  agent: 'codex',
  by: 'owner@example.test',
  at: '2026-12-09T12:00:00.000Z',
  commit: 'a'.repeat(40),
};

it('keeps the banner through a read with work unknown, and drops it on a known read without it', () => {
  const actions = studioActions(vi.fn(async () => undefined));
  const base = loopFacts();
  const known = base.work;
  if (!known) throw new Error('fixture');
  const page = (work: StudioState['work']) => (
    <LoopLocale>
      <StudioPages state={{ ...base, work }} page="work" actions={actions} />
    </LoopLocale>
  );
  const banner = () => screen.queryByText('Chosen by Codex for owner@example.test');
  const { rerender } = render(page({ ...known, autopilot: [choice] }));
  expect(banner()).toBeTruthy();
  rerender(page(undefined));
  expect(banner()).toBeTruthy();
  rerender(page({ ...known, autopilot: [choice] }));
  expect(banner()).toBeTruthy();
  rerender(page(undefined));
  expect(banner()).toBeTruthy();
  rerender(page({ ...known, autopilot: [] }));
  expect(banner()).toBeNull();
  rerender(page(undefined));
  expect(banner()).toBeNull();
});

it('never shows the banner on a planning step: its own card says what was chosen', () => {
  const actions = studioActions(vi.fn(async () => undefined));
  const base = loopFacts();
  if (!base.work) throw new Error('fixture');
  render(
    <LoopLocale>
      <StudioPages
        state={{ ...base, work: { ...base.work, autopilot: [{ ...choice, step: 'brief' }] } }}
        page="brief"
        actions={actions}
      />
    </LoopLocale>,
  );
  expect(screen.queryByText('Chosen by Codex for owner@example.test')).toBeNull();
});
