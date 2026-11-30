import type { PlanFacts, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { StudioRail } from '../studio/frame/StudioRail.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import type { StudioPage } from '../studio/types.ts';
import { studioActions } from './actions.ts';
import { BUILT_PLACES } from './built-places.ts';
import { railStage } from './loop-stage.ts';
import { StudioPages } from './pages.tsx';

function fixture(): StudioState & { plan: PlanFacts } {
  return {
    product: { name: 'Product', branch: 'main' },
    agents: { file: null, found: [] },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
    plan: {
      brief: {
        sections: {
          'The idea': 'Keep notes',
          'Who it is for': 'Teams',
          'How it earns': 'Subscription',
          'Must do': 'Write',
        },
        kind: 'b2b',
      },
      milestones: [{ name: 'First', changes: ['C-001'] }],
      changes: [
        {
          id: 'C-001',
          title: 'Write',
          milestone: 'First',
          type: 'feature',
          dependsOn: [],
          touches: [],
          branch: 'change/C-001',
          state: 'planned',
        },
      ],
      journeys: [{ role: 'Member', where: 'app', names: ['Write'] }],
      brand: null,
      unsaved: [],
    },
  };
}

function draw(page: StudioPage, state: StudioState, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
  const onStep = vi.fn();
  const post = vi.fn();
  const actions = studioActions(post);
  const view = (state: StudioState) => (
    <I18nProvider translator={translator}>
      <StudioPages page={page} state={state} actions={actions} onStep={onStep} />
    </I18nProvider>
  );
  return { ...render(view(state)), view, onStep, post };
}

it.each([
  ['brief', 'Looks right. Make the plan', 'plan'],
  ['plan', 'Looks right. On to the brand', 'brand'],
  ['journeys', 'Looks right. Plan the structure', 'structure'],
] as const)('waits for the %s turn before Next', (page, label, next) => {
  const state = fixture();
  const chat = { id: 'step', title: page, agent: 'claude' as const, state: 'running' as const };
  state.chats = [chat];
  const { rerender, view, onStep } = draw(page, state);
  for (const status of ['running', 'failed'] as const) {
    const chats = [{ ...chat, state: status }];
    rerender(view({ ...state, chats }));
    const button = screen.getByRole('button', { name: label });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.click(button);
    expect(onStep).not.toHaveBeenCalled();
  }
  rerender(view({ ...state, chats: [{ ...chat, state: 'idle' }] }));
  const button = screen.getByRole('button', { name: label });
  expect(button).toHaveProperty('disabled', false);
  fireEvent.click(button);
  expect(onStep).toHaveBeenCalledWith(
    { page: next, work: next === 'plan' || next === 'structure' ? 'planning' : 'design' },
    label,
  );
});

it('holds a failed or stopped step un-checked until a later turn succeeds', () => {
  const state = fixture();
  const chat: NonNullable<StudioState['chats']>[number] = {
    id: 'step',
    title: 'plan',
    agent: 'claude',
    state: 'failed',
  };
  state.chats = [chat];
  expect(railStage(state)).toBe('plan');
  const { rerender, view, go } = renderRail(state);
  const plan = screen.getByRole('button', { name: 'Plan — Next' });
  expect(within(plan).getByText('2')).toBeTruthy();
  expect(plan.querySelector('svg')).toBeNull();
  chat.state = 'idle';
  expect(railStage(state)).toBe('brand');
  rerender(view(state));
  expect(within(plan).getByText('2')).toBeTruthy();
  expect(plan.querySelector('svg')).toBeNull();
  expect(plan.getAttribute('aria-current')).toBe('step');
  fireEvent.click(screen.getByRole('button', { name: 'Brand — Next' }));
  expect(go).toHaveBeenCalledExactlyOnceWith('brand');
  rerender(view(state, 'brand'));
  expect(within(plan).queryByText('2')).toBeNull();
  expect(plan.querySelector('svg')).toBeTruthy();
  expect(plan.getAttribute('aria-current')).toBeNull();
});

function renderRail(state: StudioState) {
  const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
  const go = vi.fn();
  const view = (state: StudioState, page: StudioPage = 'plan') => (
    <I18nProvider translator={translator}>
      <StudioRail
        rail={{ form: 'loop', stage: railStage(state) }}
        places={BUILT_PLACES}
        page={page}
        collapsed={false}
        onGo={go}
        product={{ ...state.product, agent: { name: '', line: '' } }}
      />
    </I18nProvider>
  );
  return { ...render(view(state)), view, go };
}

it.each([
  [
    'en',
    'Start from this one',
    'Warm and human',
    'Approve the brand',
    'Start from Warm and human: apply its theme, type, corners and voice to design/theme.ts and DESIGN.md.',
    'Applying this direction to your design files.',
    'Starts from Soft',
  ],
  [
    'es',
    'Empezar con esta',
    'Cálido y humano',
    'Aprobar la marca',
    'Empieza con Cálido y humano: aplica su tema, tipografía, esquinas y voz a design/theme.ts y DESIGN.md.',
    'Aplicando esta dirección a tus archivos de diseño.',
    'Parte de Suave',
  ],
])(
  'applies a picked brand through its chat and waits for the files in %s',
  async (locale, start, name, approve, words, applying, base) => {
    const state = fixture();
    state.plan.themeFingerprint = 'the-shown-brand';
    const { rerender, view, onStep, post } = draw('brand', state, locale);
    const pick = screen.getAllByRole('button', { name: start })[1];
    if (!pick) throw new Error('missing direction');
    fireEvent.click(pick);
    expect(screen.getByRole('heading', { name })).toBeTruthy();
    expect(onStep).toHaveBeenCalledExactlyOnceWith({ page: 'brand', work: 'design' }, words);
    for (const theme of [undefined, 'neutral']) {
      rerender(view({ ...state, plan: { ...state.plan, theme } }));
      expect(screen.getByText(applying)).toBeTruthy();
      expect(screen.queryByText(base)).toBeNull();
      const button = screen.getByRole('button', { name: approve });
      expect(button).toHaveProperty('disabled', true);
      fireEvent.click(button);
      expect(post).not.toHaveBeenCalled();
    }
    rerender(view({ ...state, plan: { ...state.plan, theme: 'soft' } }));
    expect(screen.getByText(base)).toBeTruthy();
    expect(screen.getByRole('heading', { name: state.product.name })).toBeTruthy();
    expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', true);
    post.mockResolvedValueOnce({ ok: true, files: [] });
    fireEvent.click(
      screen.getByRole('button', {
        name: locale === 'es' ? 'Guardar este paso' : 'Save this step',
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', false),
    );
    fireEvent.click(screen.getByRole('button', { name: approve }));
    expect(post).toHaveBeenCalledWith('/api/approve', {
      kind: 'brand',
      direction: 'soft',
      fingerprint: 'the-shown-brand',
    });
  },
);

it('shows nine numbered loop steps and opens Work from Build', () => {
  const state: StudioState = { ...fixture(), plan: undefined };
  const rail = renderRail(state);
  const list = rail.container.querySelector('ol');
  if (!list) throw new Error('missing steps');
  const steps = within(list).getAllByRole('listitem');
  expect(steps).toHaveLength(9);
  steps.forEach((step, index) => {
    expect(within(step).getByText(String(index + 1))).toBeTruthy();
  });
  expect(screen.getByRole('button', { name: 'Live and learn' })).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('button', { name: 'Build' }));
  expect(rail.go).toHaveBeenCalledWith('build');
  rail.unmount();
  const work = draw('work', state);
  const markup = work.container.innerHTML;
  work.unmount();
  const build = draw('build', state);
  expect(build.container.innerHTML).toBe(markup);
  expect(screen.getByRole('heading', { name: 'Work' })).toBeTruthy();
  expect(screen.getByText('Unknown')).toBeTruthy();
});

it('frees a step once any of its chats ended well, and holds it while one runs', () => {
  const state = fixture();
  const chat = (id: string, status: 'idle' | 'running' | 'failed') =>
    ({ id, title: 'plan', agent: 'claude', state: status }) as NonNullable<
      StudioState['chats']
    >[number];
  state.chats = [chat('first', 'failed'), chat('retry', 'idle')];
  expect(railStage(state)).toBe('brand');
  state.chats = [chat('first', 'failed'), chat('second', 'failed')];
  expect(railStage(state)).toBe('plan');
  state.chats = [chat('done', 'idle'), chat('again', 'running')];
  expect(railStage(state)).toBe('plan');
});
