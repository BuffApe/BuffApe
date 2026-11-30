import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import drawingEn from '../../../../../apps/playground/prototype/0811/fu37d/words.en.ts';
import drawingEs from '../../../../../apps/playground/prototype/0811/fu37d/words.es.ts';
import { studioActions } from '../app/actions.ts';
import { LoopLocale, loopFacts } from '../app/test/loop-fixture.tsx';
import { LoopSteps } from './frame/LoopSteps.tsx';
import { studioCatalog } from './i18n/index.ts';
import { PrototypeSnapshot } from './loop/PrototypeSnapshot.tsx';
import { ServedBrand } from './loop/ServedBrand.tsx';
import { LOOP_STAGES } from './types.ts';

it.each(['en', 'es'] as const)(
  'keeps the drawing snapshot journey identical to shipped guidance (%s)',
  (locale) => {
    const drawing = locale === 'es' ? drawingEs : drawingEn;
    expect(drawing['fu37.intro']).toBe(studioCatalog[locale]?.['studio.loop.snapshot.journey']);
  },
);

it.each(['en', 'es'] as const)('labels only the next unfinished rail step (%s)', (locale) => {
  const next = locale === 'es' ? 'Siguiente' : 'Next';
  for (const stage of LOOP_STAGES) {
    for (const page of LOOP_STAGES) {
      for (const collapsed of [false, true]) {
        const view = render(
          <LoopLocale locale={locale}>
            <LoopSteps stage={stage} page={page} collapsed={collapsed} onGo={vi.fn()} />
          </LoopLocale>,
        );
        const rows = screen.getAllByRole('listitem');
        rows.forEach((row, index) => {
          const button = within(row).getByRole('button');
          const isNext = LOOP_STAGES[index] === stage;
          expect(button.getAttribute('aria-label')?.includes(next)).toBe(isNext);
          expect(button.title.includes(next)).toBe(isNext);
          expect(button.getAttribute('aria-current')).toBe(
            page === LOOP_STAGES[index] ? 'step' : null,
          );
        });
        view.unmount();
      }
    }
  }
});

it.each(['en', 'es'] as const)(
  'distinguishes the base from the chosen direction everywhere (%s)',
  (locale) => {
    const state = loopFacts();
    if (!state.plan) throw new Error('missing plan');
    state.plan.theme = 'neutral';
    state.plan.themeDirection = 'Warm and human';
    state.effectiveLevel = 'auto';
    const onStep = vi.fn();
    const props = { state, actions: studioActions(vi.fn()), onStep };
    const description =
      locale === 'es'
        ? 'Parte de Neutral; dirección elegida: Warm and human'
        : 'Starts from Neutral; chosen direction: Warm and human';
    const view = render(
      <LoopLocale locale={locale}>
        <ServedBrand {...props} />
      </LoopLocale>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Warm and human' })).toBeTruthy();
    expect(screen.getByText(description)).toBeTruthy();
    expect(screen.getByText(/ · Warm and human · /)).toBeTruthy();
    expect(screen.getByText(/Warm and human/, { selector: 'strong' })).toBeTruthy();

    // With no approval yet, the same applied direction is a selectable product card.
    state.plan.brand = null;
    view.rerender(
      <LoopLocale locale={locale}>
        <ServedBrand {...props} />
      </LoopLocale>,
    );
    const heading = screen.getByRole('heading', { level: 2, name: 'Warm and human' });
    expect(heading.nextElementSibling?.textContent).toBe(description);
    const card = heading.closest('section');
    if (!card) throw new Error('missing direction card');
    fireEvent.click(within(card).getByRole('button'));
    expect(onStep.mock.calls[0]?.[1]).toContain('Warm and human');
    expect(onStep.mock.calls[0]?.[1]).not.toContain('Clear and calm');
    expect(state.plan.theme).toBe('neutral');
    expect(state.plan.themeDirection).toBe('Warm and human');
  },
);

it.each(['en', 'es'] as const)(
  'uses the step save name for Prototype and its guidance (%s)',
  (locale) => {
    const label = locale === 'es' ? 'Guardar este paso' : 'Save this step';
    const onSave = vi.fn();
    render(
      <LoopLocale locale={locale}>
        <PrototypeSnapshot
          reply={{
            status: 'idle',
            source: { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: true },
          }}
          pending={false}
          record={{ busy: false, recorded: false }}
          onSave={onSave}
          onStart={vi.fn()}
          onStop={vi.fn()}
          onRecord={vi.fn()}
        />
      </LoopLocale>,
    );
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(screen.getByRole('region', { name: new RegExp(label) })).toBeTruthy();
    expect(screen.getAllByText(new RegExp(label), { selector: 'p' })).toHaveLength(2);
    const catalog = studioCatalog[locale];
    expect(catalog?.['studio.loop.snapshot.save']).toBe(
      catalog?.['studio.loop.planning.save.button'],
    );
  },
);

it('keeps the old Prototype save name out of every studio catalog', () => {
  for (const catalog of Object.values(studioCatalog)) {
    for (const text of Object.values(catalog)) {
      expect(text).not.toMatch(/save source|guardar código/i);
    }
  }
});
