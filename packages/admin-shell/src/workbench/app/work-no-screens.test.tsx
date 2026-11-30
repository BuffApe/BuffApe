import type { StudioState } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import en from '../studio/i18n/work.en.ts';
import es from '../studio/i18n/work.es.json';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { codingPrerequisite } from './work.ts';

const words = { en, es };
/** C-001 has screens and an approved version; C-002 has neither a version nor a screen. */
function facts(...declared: [unknown?]) {
  const state = loopFacts();
  const change = state.plan?.changes[0];
  if (!change) throw new Error('fixture');
  state.plan?.changes.push({
    ...change,
    id: 'C-002',
    title: 'Backend change',
    branch: 'change/C-002',
    ...(declared.length ? { noScreens: declared[0] } : {}),
  } as never);
  return state;
}
function draw(state: StudioState, locale: 'en' | 'es' = 'en') {
  const actions = studioActions(vi.fn());
  actions.go = vi.fn();
  const onStep = vi.fn();
  const ui = render(
    <LoopLocale locale={locale}>
      <StudioPages state={state} page="work" actions={actions} onStep={onStep} />
    </LoopLocale>,
  );
  return { ...ui, onStep };
}
const choose = (id: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^(?:Choose|Elegir) ${id} `) }));

describe.each(['en', 'es'] as const)('%s Work for a change with no screens', (locale) => {
  const w = words[locale];
  it('is ready to code with no prototype words and sends its request', async () => {
    const { container, onStep } = draw(facts(true), locale);
    choose('C-002');
    expect(screen.getByText(w['studio.work.status.no-screens'])).toBeTruthy();
    expect(screen.getByText(w['studio.work.reason.no-screens'])).toBeTruthy();
    expect(screen.queryByText(w['studio.work.reason.missing'])).toBeNull();
    expect(screen.queryByText(/Prototype version|Versión del prototipo/)).toBeNull();
    expect(screen.queryByRole('button', { name: w['studio.work.open'] })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: w['studio.work.compose'] }));
    const composer = container.querySelector('[data-composer-change="C-002"]') as HTMLElement;
    fireEvent.change(within(composer).getByRole('textbox'), { target: { value: 'Build it' } });
    fireEvent.click(within(composer).getByRole('button', { name: w['studio.work.send'] }));
    await waitFor(() =>
      expect(onStep).toHaveBeenCalledWith(
        { page: 'work', work: 'coding', change: 'C-002' },
        'Build it',
      ),
    );
  });
  it.each([
    ['says nothing', []],
    ['says false', [false]],
    ['says a word', ['true']],
  ] as const)('keeps the gate when the change %s about screens', (_name, declared) => {
    draw(facts(...declared), locale);
    choose('C-002');
    expect(screen.getByText(w['studio.work.reason.missing'])).toBeTruthy();
    expect(screen.queryByText(w['studio.work.status.no-screens'])).toBeNull();
    expect(screen.getByRole('button', { name: w['studio.work.compose'] })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: w['studio.work.open'] })).toBeTruthy();
  });
  it('still shows the approved version of a change with screens as before', () => {
    draw(facts(true), locale);
    choose('C-001');
    expect(screen.getByText(w['studio.work.status.ready'])).toBeTruthy();
    expect(screen.queryByText(w['studio.work.status.no-screens'])).toBeNull();
  });
});

it('is ready from the plan and the versions together; a failed read makes it unknown', () => {
  const state = facts(true);
  expect(codingPrerequisite(state, 'C-002')).toEqual({ status: 'ready', noScreens: true });
  // A failed studio read clears the versions, so no change is ready, declared or not.
  delete state.versions;
  expect(codingPrerequisite(state, 'C-002').status).toBe('unknown');
  expect(codingPrerequisite(state, 'C-001').status).toBe('unknown');
  expect(codingPrerequisite(facts(true), 'C-009').status).toBe('unknown');
  expect(codingPrerequisite(null, 'C-002').status).toBe('unknown');
});

it('shows the unknown words and a disabled composer for a no-screens change after a failed read', () => {
  const state = facts(true);
  delete state.versions;
  draw(state);
  choose('C-002');
  expect(screen.getByText(words.en['studio.work.reason.unknown'])).toBeTruthy();
  expect(screen.queryByText(words.en['studio.work.status.no-screens'])).toBeNull();
  expect(screen.getByRole('button', { name: words.en['studio.work.compose'] })).toHaveProperty(
    'disabled',
    true,
  );
});
