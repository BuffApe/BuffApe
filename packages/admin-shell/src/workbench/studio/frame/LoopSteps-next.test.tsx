import type { StudioState } from '@buffcore/contracts/workbench';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_PLACES } from '../../app/built-places.ts';
import { railStage } from '../../app/loop-stage.ts';
import { StudioPlaces } from '../../app/places.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import type { StudioPage } from '../types.ts';
import { StudioRail } from './StudioRail.tsx';

function finished() {
  const state = loopFacts();
  state.product.branch = 'main';
  if (!state.plan || !state.work) throw new Error('missing fixture');
  for (const change of state.plan.changes) change.state = 'merged';
  for (const tree of state.work.worktrees) tree.merge = 'merged';
  state.release = { commit: 'a'.repeat(40), required: true, state: 'passed' };
  return state;
}

function draw(state: StudioState, locale: string, page: StudioPage, stage = railStage(state)) {
  render(
    <LoopLocale locale={locale}>
      <StudioPlaces state={state} page={page}>
        <StudioRail
          rail={{ form: 'loop', stage }}
          places={BUILT_PLACES}
          page={page}
          product={{ ...state.product, agent: { name: 'Codex', line: '' } }}
          collapsed={false}
          onGo={vi.fn()}
        />
      </StudioPlaces>
    </LoopLocale>,
  );
  return within(screen.getByRole('navigation'));
}

describe.each(['en', 'es'] as const)('%s next rail label', (locale) => {
  const next = locale === 'es' ? /Siguiente/ : /Next/;
  const names =
    locale === 'es'
      ? { brief: 'Resumen', brand: 'Marca', prototype: 'Prototipo' }
      : { brief: 'Brief', brand: 'Brand', prototype: 'Prototype' };

  it('names the first unfinished step', () => {
    const state = loopFacts();
    state.plan = undefined;
    const rail = draw(state, locale, 'brief');
    const button = rail.getByRole('button', { name: next });
    expect(button.textContent).toContain(names.brief);
    expect(button.title).toMatch(next);
    expect(button).toHaveProperty('disabled', false);
  });

  it('names the middle unfinished step after earlier ticks', () => {
    const state = loopFacts();
    if (!state.plan) throw new Error('missing plan');
    state.plan.brand = null;
    const rail = draw(state, locale, 'brand');
    expect(rail.getByRole('button', { name: next }).textContent).toContain(names.brand);
    for (const row of rail.getAllByRole('listitem').slice(0, 2)) {
      expect(row.querySelector('button > span > svg')).not.toBeNull();
    }
  });

  it.each(['prototype', 'release'] as const)(
    'does not name the approved, merged prototype as next while viewing %s',
    (page) => {
      const state = finished();
      expect(railStage(state)).toBe('prototype');
      const rail = draw(state, locale, page);
      expect(rail.queryByRole('button', { name: next })).toBeNull();
      const prototype = rail.getByRole('button', { name: names.prototype });
      expect(prototype.title).not.toMatch(next);
      expect(prototype.querySelector('button > span > svg') !== null).toBe(page !== 'prototype');
      // Today selection still fills its number; the stage does not advance past Prototype.
      const selected = rail.getByRole('button', { current: 'step' });
      expect((selected.firstElementChild as HTMLElement).style.background).toBe(
        'var(--brand-solid)',
      );
      expect(selected.getAttribute('aria-label')).not.toMatch(next);
    },
  );

  it('keeps an unapproved latest prototype next despite a merged change and passing release proof', () => {
    const state = finished();
    const record = state.versions?.[0];
    if (!record?.approved) throw new Error('missing approval');
    record.approved.version = 1;
    const rail = draw(state, locale, 'prototype');
    expect(rail.getByRole('button', { name: next }).textContent).toContain(names.prototype);
  });

  it('does not label the disabled Live and learn control', () => {
    const rail = draw(loopFacts(), locale, 'release', 'live');
    const live = rail.getAllByRole('button').find((button) => button.textContent?.includes('9'));
    expect(live).toHaveProperty('disabled', true);
    expect(live?.getAttribute('aria-label')).not.toMatch(next);
    expect(live?.title).not.toMatch(next);
    expect(rail.queryByRole('button', { name: next })).toBeNull();
  });

  it('has no next label when all planned work is done, even on an earlier selected step', () => {
    const state = finished();
    expect(state.plan?.changes.every((change) => change.state === 'merged')).toBe(true);
    expect(state.release?.state).toBe('passed');
    const rail = draw(state, locale, 'brief');
    expect(rail.queryByRole('button', { name: next })).toBeNull();
    expect(rail.getByRole('button', { current: 'step' }).getAttribute('aria-label')).not.toMatch(
      next,
    );
  });
});
