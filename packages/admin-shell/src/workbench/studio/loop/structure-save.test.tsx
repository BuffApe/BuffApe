import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { newChatFor } from '../../app/chat.ts';
import { loopStage } from '../../app/loop-stage.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';

const file = 'plan/structure.md';
const structure = {
  rows: [{ section: 'Notes', screen: '/notes', who: 'members', place: 'app', main: true }],
  notes: ['Note detail: inside Notes; Back to its list.', 'Phone: tabs; wider: rail.'],
};

it.each(['en', 'es'])(
  'saves Structure through the shared review, then opens Prototype (%s)',
  async (locale) => {
    const state = loopFacts();
    state.product.branch = 'main';
    if (!state.plan) throw new Error('Missing plan');
    state.plan.structure = structure;
    state.plan.unsaved = [file];
    const post = vi.fn(async (_path: string, body: unknown) => {
      const request = body as { fingerprint?: string; files?: string[] };
      return request.fingerprint
        ? { ok: true, commit: 'abc1234', files: request.files, other: [] }
        : {
            ok: false,
            preview: [file],
            candidates: [file, 'plan/journeys.md'],
            other: ['plan/journeys.md'],
            fingerprint: 'reviewed',
          };
    });
    const onStep = vi.fn();
    render(
      <LoopLocale locale={locale}>
        <StudioPages state={state} page="structure" actions={studioActions(post)} onStep={onStep} />
      </LoopLocale>,
    );
    expect(screen.getByText(locale === 'es' ? 'Borrador' : 'Drafted')).toBeTruthy();
    const next = () =>
      screen.getByRole('button', {
        name: locale === 'es' ? 'Está bien. Haz el prototipo' : 'Looks right. Make the prototype',
      });
    // Next saves the step itself; the files list themselves, ticked, in Details.
    for (const b of await screen.findAllByRole('button', { name: /^(Details|Detalles)$/ }))
      fireEvent.click(b);
    const card = await screen.findByRole('region', {
      name: locale === 'es' ? 'Archivos para este guardado' : 'Files for this save',
    });
    expect(within(card).getByRole('checkbox', { name: file })).toHaveProperty('checked', true);
    expect(within(card).getByRole('checkbox', { name: 'plan/journeys.md' })).toHaveProperty(
      'checked',
      false,
    );
    const confirm = await screen.findByRole('button', {
      name: locale === 'es' ? 'Guardar' : 'Save',
    });
    await waitFor(() => expect(confirm).toHaveProperty('disabled', false));
    await act(async () => fireEvent.click(confirm));
    await waitFor(() => expect(next()).toHaveProperty('disabled', false));
    expect(post).toHaveBeenLastCalledWith('/api/save', {
      step: 'structure',
      files: [file],
      fingerprint: 'reviewed',
    });
    fireEvent.click(next());
    expect(onStep).toHaveBeenLastCalledWith(
      { page: 'prototype', work: 'design' },
      next().textContent,
    );
  },
);

it('keeps an older product not started without inventing saved or approved structure', () => {
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing plan');
  state.plan.unsaved = [];
  delete state.plan.structure;
  const onStep = vi.fn();
  render(
    <LoopLocale>
      <StudioPages
        state={state}
        page="structure"
        actions={studioActions(vi.fn())}
        onStep={onStep}
      />
    </LoopLocale>,
  );
  expect(loopStage(state)).toBe('structure');
  expect(screen.getByText('Not started')).toBeTruthy();
  expect(screen.queryByText('Saved')).toBeNull();
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Draft structure from journeys' }));
  expect(onStep.mock.calls[0]?.[0]).toEqual(newChatFor('structure'));
  expect(newChatFor('structure')).toEqual({ page: 'structure', work: 'planning' });
});

it('uses the same step decision for missing, clean, unsaved and invalid files', () => {
  const state = loopFacts();
  if (!state.plan) throw new Error('Missing plan');
  delete state.plan.structure;
  expect(loopStage(state)).toBe('structure');
  state.plan.structure = structure;
  state.plan.unsaved = [];
  expect(loopStage(state)).toBe('prototype');
  state.plan.unsaved = [file];
  expect(loopStage(state)).toBe('structure');
  state.plan.unsaved = [];
  state.plan.structure = { rows: [], notes: [], problem: 'Archive needs a first screen.' };
  expect(loopStage(state)).toBe('structure');
  const onStep = vi.fn();
  render(
    <LoopLocale>
      <StudioPages
        state={state}
        page="structure"
        actions={studioActions(vi.fn())}
        onStep={onStep}
      />
    </LoopLocale>,
  );
  // The problem goes back to the agent in one press, beside the problem, with its words.
  fireEvent.click(
    within(screen.getByRole('alert')).getByRole('button', { name: /^Ask .+ to fix it$/ }),
  );
  expect(onStep).toHaveBeenCalledWith(
    newChatFor('structure'),
    expect.stringContaining('Archive needs a first screen.'),
    undefined,
    true,
  );
  expect(screen.getByRole('alert').textContent).toContain('Archive');
  expect(screen.queryByText('Saved')).toBeNull();
  expect(screen.getByText('Drafted')).toBeTruthy();
  // Saving comes first; Next waits below it, saying why.
  expect(screen.getByRole('button', { name: 'Looks right. Make the prototype' })).toHaveProperty(
    'disabled',
    true,
  );
  expect(screen.getByRole('button', { name: 'Correct structure in chat' })).toBeTruthy();
});

it.each(['en', 'es'])(
  'keeps an invalid committed Structure drafted until valid router facts arrive (%s)',
  (locale) => {
    const state = loopFacts();
    if (!state.plan) throw new Error('Missing plan');
    state.plan.unsaved = [];
    state.plan.structure = { ...structure, problem: 'Correct the First screen column.' };
    const view = (facts: typeof state) => (
      <LoopLocale locale={locale}>
        <StudioPages
          state={facts}
          page="structure"
          actions={studioActions(vi.fn())}
          onStep={vi.fn()}
        />
      </LoopLocale>
    );
    const ui = render(view(state));
    const saved = locale === 'es' ? 'Guardado' : 'Saved';
    expect(screen.queryByText(saved)).toBeNull();
    expect(screen.getByText(locale === 'es' ? 'Borrador' : 'Drafted')).toBeTruthy();
    const corrected = { ...state, plan: { ...state.plan, structure } };
    ui.rerender(view(corrected));
    expect(screen.getAllByText(saved).length).toBeGreaterThan(0);
  },
);
