import type { PlanFacts, StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { StudioRail } from '../studio/frame/StudioRail.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import type { StudioPage } from '../studio/types.ts';
import { studioActions } from './actions.ts';
import { BUILT_PLACES } from './built-places.ts';
import { railStage, stepAsking } from './loop-stage.ts';
import { StudioPages } from './pages.tsx';
import { StudioPlaces } from './places.ts';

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
  // While the turn runs, the card says the agent works and offers no Next.
  expect(screen.getByRole('region', { name: /is working$/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: label })).toBeNull();
  rerender(view({ ...state, chats: [{ ...chat, state: 'failed' }] }));
  const held = screen.getByRole('button', { name: label });
  expect(held).toHaveProperty('disabled', true);
  fireEvent.click(held);
  expect(onStep).not.toHaveBeenCalled();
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
    'Warm',
    'Approve the brand',
    'Start from Warm, then make it this product’s own: its own brand color, grounds and corners in design/theme.ts, and its own words in DESIGN.md.',
    'Applying this direction to your design files.',
    'Starts from Warm',
  ],
  [
    'es',
    'Empezar con esta',
    'Cálido',
    'Aprobar la marca',
    'Empieza con Cálido y hazla propia de este producto: su propio color de marca, fondos y esquinas en design/theme.ts, y sus propias palabras en DESIGN.md.',
    'Aplicando esta dirección a tus archivos de diseño.',
    'Parte de Cálido',
  ],
])(
  'applies a picked brand through its chat and waits for the files in %s',
  async (locale, start, name, approve, words, applying, base) => {
    const state = fixture();
    state.plan.themeFingerprint = 'the-shown-brand';
    const { rerender, view, onStep, post } = draw('brand', state, locale);
    // The page lists its own files on opening (a clean list), and again when the theme changes.
    post.mockResolvedValue({ ok: true, files: [] });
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
      expect(post).not.toHaveBeenCalledWith('/api/approve', expect.anything());
    }
    rerender(view({ ...state, plan: { ...state.plan, theme: 'warm' } }));
    expect(screen.getByText(base)).toBeTruthy();
    expect(screen.getByRole('heading', { name: state.product.name })).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: approve })).toHaveProperty('disabled', false),
    );
    fireEvent.click(screen.getByRole('button', { name: approve }));
    expect(post).toHaveBeenCalledWith('/api/approve', {
      kind: 'brand',
      direction: 'warm',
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

describe('a step whose chat still asks the person', () => {
  const asking = (page: string, count?: number) =>
    ({
      id: `${page}-chat`,
      title: page,
      page,
      agent: 'claude',
      state: 'idle',
      ...(count ? { openQuestions: count } : {}),
    }) as NonNullable<StudioState['chats']>[number];
  const rail = (state: StudioState) => {
    const translator = createI18n({ catalogs: [studioCatalog], locale: 'en' });
    return render(
      <I18nProvider translator={translator}>
        <StudioPlaces state={state} page="plan">
          <StudioRail
            rail={{ form: 'loop', stage: railStage(state) }}
            places={BUILT_PLACES}
            page="plan"
            collapsed={false}
            onGo={vi.fn()}
            product={{ ...state.product, agent: { name: '', line: '' } }}
          />
        </StudioPlaces>
      </I18nProvider>,
    );
  };

  it('a saved Brief with two questions open is not done, and the rail offers no next step', () => {
    const state = fixture();
    state.chats = [asking('brief', 2)];
    expect(railStage(state)).toBe('brief');
    rail(state);
    const brief = screen.getByRole('button', { name: /^Brief/ });
    expect(within(brief).getByText('1')).toBeTruthy();
    expect(within(brief).getByText('Waiting for you')).toBeTruthy();
    expect(screen.queryByRole('button', { name: / — Next$/ })).toBeNull();
  });

  it('with no open questions the rail moves on as before', () => {
    const state = fixture();
    state.chats = [asking('brief')];
    expect(railStage(state)).toBe('brand');
    rail(state);
    expect(screen.getByRole('button', { name: 'Brand — Next' })).toBeTruthy();
    expect(screen.queryByText('Waiting for you')).toBeNull();
  });

  it('questions on another step’s chat hold that step only', () => {
    const state = fixture();
    state.chats = [asking('plan', 1)];
    expect(railStage(state)).toBe('plan');
    rail(state);
    expect(within(screen.getByRole('button', { name: /^Brief/ })).queryByText('1')).toBeNull();
    const plan = screen.getByRole('button', { name: /^Plan/ });
    expect(within(plan).getByText('Waiting for you')).toBeTruthy();
    expect(screen.queryByRole('button', { name: / — Next$/ })).toBeNull();
  });

  it('reads only a chat that names its step, and holds only planning steps', () => {
    const state = fixture();
    const untitled = { ...asking('brief', 2), page: undefined };
    state.chats = [untitled];
    expect(railStage(state)).toBe('brand');
    state.chats = [asking('brand', 1), asking('prototype', 1), asking('plan', 1)];
    expect(stepAsking(state, 'brand')).toBe(false);
    expect(stepAsking(state, 'prototype')).toBe(false);
    expect(stepAsking(state, 'plan')).toBe(true);
  });
});
