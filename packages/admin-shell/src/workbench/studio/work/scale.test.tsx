import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { studioActions } from '../../app/actions.ts';
import { StudioPages } from '../../app/pages.tsx';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import type { StudioPage } from '../types.ts';
import { scaleFacts } from './work-test-data.ts';

const button = (name: string) => screen.getByRole('button', { name });
const expand = (name: string) => fireEvent.click(button(name));
const radio = (name: string) => screen.getByRole('radio', { name });
const choose = (name: string) => fireEvent.click(radio(name));
const nextStep = (row: HTMLElement) => row.querySelector('[data-work-next]')?.textContent;
const rows = (scope = screen) =>
  scope.getAllByRole('article').map((row) => row.getAttribute('aria-label')?.split(' ')[0]);
const body = (toggle: HTMLElement) =>
  within(document.getElementById(toggle.getAttribute('aria-controls') ?? '') as HTMLElement);
const description = (control: HTMLElement) =>
  document.getElementById(control.getAttribute('aria-describedby') ?? '')?.textContent;

function draw(state = scaleFacts(), locale = 'en') {
  const post = vi.fn(async () => ({ ok: true }));
  const actions = studioActions(post);
  function Pages() {
    const [page, go] = useState<StudioPage>('work');
    actions.go = go;
    return (
      <>
        {page === 'prototype' && (
          <button type="button" onClick={() => go('work')}>
            Back to Work
          </button>
        )}
        <StudioPages {...{ state, page, actions }} />
      </>
    );
  }
  return render(
    <LoopLocale locale={locale}>
      <Pages />
    </LoopLocale>,
  );
}

it('lists seven active changes in order and expands the two folds in place', () => {
  draw();
  expect(radio('List')).toHaveProperty('checked', true);
  const search = screen.getByRole('searchbox');
  expect(
    radio('List').compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(rows()).toEqual(['C-016', 'C-018', 'C-015', 'C-017', 'C-019', 'C-020', 'C-021']);
  expect(button('14 done').getAttribute('aria-expanded')).toBe('false');
  expect(button('105 later').getAttribute('aria-expanded')).toBe('false');
  expand('14 done');
  expect(body(button('14 done')).getAllByRole('article')).toHaveLength(14);
  expand('105 later');
  expect(body(button('105 later')).getAllByRole('article')).toHaveLength(105);
  expect(rows()).toHaveLength(126);
  expand('14 done');
  expect(rows()).toHaveLength(112);
});

it('opens the current milestone with a three-row preview and keeps 21 other milestones separate', () => {
  draw();
  choose('By milestone');
  const current = button('Milestone 3 3 of 10 done');
  expect(current.getAttribute('aria-expanded')).toBe('true');
  expect(rows()).toEqual(['C-016', 'C-018', 'C-015']);
  const show = button('Show all 10');
  expect(description(show)).toBe('Milestone 3');
  fireEvent.click(show);
  expect(body(current).getAllByRole('article')).toHaveLength(10);
  expand('Show fewer');
  expect(rows()).toHaveLength(3);
  expect(button('Milestone 1 6 done').getAttribute('aria-expanded')).toBe('false');
  expect(button('Milestone 2 5 done').getAttribute('aria-expanded')).toBe('false');
  const later = Array.from({ length: 19 }, (_, index) =>
    button(`Milestone ${index + 4} ${index < 10 ? 6 : 5} changes`),
  );
  for (const row of later) expect(row.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(later[1] as HTMLElement);
  expect(rows()).toHaveLength(6);
  expect(description(button('Show all 6'))).toBe('Milestone 5');
});

it('groups across milestones by journey and previews the highest-priority rows first', () => {
  draw();
  choose('By journey');
  const find = button('Find notes 124 changes');
  const write = button('Write a note 2 changes');
  expect(find.getAttribute('aria-expanded')).toBe('true');
  expect(write.getAttribute('aria-expanded')).toBe('true');
  expect(rows()).toEqual(['C-016', 'C-018', 'C-015', 'C-017', 'C-019']);
  expand('Show all 124');
  expect(body(find).getAllByRole('article')).toHaveLength(124);
  expect(body(write).getAllByRole('article')).toHaveLength(2);
});

it('returns from the waiting change with the view, folds, preview and filters intact', () => {
  draw();
  choose('By milestone');
  expand('Show all 10');
  fireEvent.change(screen.getByRole('combobox', { name: 'Journey' }), {
    target: { value: ':Find notes' },
  });
  expand('Milestone 5 6 changes');
  expand('Choose C-018 Choose a saving message');
  expect(screen.getByText('C-018 · Choose a saving message')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Approve v2' })).toBeTruthy();
  expand('Back to Work');
  expect(radio('By milestone')).toHaveProperty('checked', true);
  expect(screen.getByRole('combobox', { name: 'Journey' })).toHaveProperty('value', ':Find notes');
  expect(button('Milestone 5 6 changes').getAttribute('aria-expanded')).toBe('true');
  expect(description(button('Show fewer'))).toBe('Milestone 3');
  expect(screen.getByText('Retry a save online')).toBeTruthy();
  expect(screen.queryByText('Clear the search')).toBeNull();
});

it.each([
  ['en', 'Waits for “Save a draft offline” +2 more', 'Waits for another change', 'Search changes'],
  ['es', 'Espera a «Save a draft offline» +2 más', 'Espera a otro cambio', 'Buscar cambios'],
])(
  'names a blocking change in %s, including when filtered out, and handles an unknown one',
  (locale, next, unknown, search) => {
    draw(scaleFacts(), locale);
    const retry = () => screen.getByRole('article', { name: /^C-020 / });
    expect(nextStep(retry())).toBe(next);
    expect(nextStep(screen.getByRole('article', { name: /^C-021 / }))).toBe(unknown);
    fireEvent.change(screen.getByRole('searchbox', { name: search }), {
      target: { value: 'c-020' },
    });
    expect(rows()).toEqual(['C-020']);
    expect(nextStep(retry())).toBe(next);
  },
);

it.each([0, 3])('keeps a %i-change plan short', (count) => {
  const state = scaleFacts();
  if (!state.plan) throw new Error('Missing test plan');
  state.plan.changes = state.plan.changes.slice(14, 14 + count);
  draw(state);
  expect(
    screen.getByText(
      'A change is one piece of the product, built and checked on its own, then merged.',
    ),
  ).toBeTruthy();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByRole('radiogroup')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open coding composer' })).toBeNull();
  expect(screen.queryAllByRole('article')).toHaveLength(count);
  if (!count) expect(screen.getByText('No changes yet.')).toBeTruthy();
});
