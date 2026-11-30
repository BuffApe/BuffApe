import type { StudioState } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { workbenchCatalog } from '../catalog.ts';
import { StudioRail } from '../studio/frame/StudioRail.tsx';
import { studioCatalog } from '../studio/i18n/index.ts';
import type { StudioPage } from '../studio/types.ts';
import { studioActions } from './actions.ts';
import { BUILT_PLACES } from './frame.ts';
import { StudioPages } from './pages.tsx';
import { devicesProps, releaseProps, releasesProps, setupProps } from './run.ts';
import { workView } from './work.ts';

const facts: StudioState = {
  product: { name: 'Example', branch: 'main' },
  agents: { file: null, found: [] },
  stack: { state: 'stopped', app: '', admin: '', api: '' },
  runs: {},
  seeds: [],
};

function draw(page: StudioPage, locale = 'en', state = facts) {
  const post = vi.fn(async () => ({}));
  const actions = studioActions(post);
  actions.go = vi.fn();
  const translator = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale,
    pseudo: true,
  });
  const result = render(
    <I18nProvider translator={translator}>
      <StudioPages state={state} page={page} actions={actions} />
    </I18nProvider>,
  );
  return { ...result, post, actions, translator };
}

const main = 'a'.repeat(40);
const proof = (state: 'passed' | 'failed' | 'running' | 'unknown') =>
  ({ commit: main, required: true, state }) as const;

const signed = {
  kind: 'release',
  signatures: [
    { by: 'person@example.test', at: new Date().toISOString(), commit: main, fingerprint: main },
  ],
};

/** Fill and review the release form as a person does. */
function reviewForm(locale = 'en') {
  const en = locale === 'en';
  fireEvent.change(screen.getByRole('textbox', { name: en ? 'SSH destination' : 'Destino SSH' }), {
    target: { value: 'owner@product.test' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: en ? 'Address' : 'Dirección' }), {
    target: { value: 'product.example' },
  });
  fireEvent.click(
    screen.getByRole('button', {
      name: en ? 'Review destination and address' : 'Revisar destino y dirección',
    }),
  );
}

describe('the last studio command doors', () => {
  it.each(['en', 'es'])(
    'blocks the ship ask until the snapshot after merging passes, then enables it (%s)',
    (locale) => {
      const state = structuredClone(facts);
      state.work = {
        worktrees: [
          {
            change: 'C-001',
            branch: 'change/C-001-first',
            path: '/work/first',
            ahead: 0,
            behind: 1,
            merge: 'merged',
            dirty: 0,
          },
        ],
        clashes: [],
        merging: null,
      };
      state.runs['post-merge'] = { state: 'failed' };
      state.release = proof('failed');
      const { rerender, translator, actions, post } = draw('release', locale, state);
      reviewForm(locale);
      const button = screen.getByRole('button', {
        name: translator.t(locale, 'studio.later.rel.approve'),
      }) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(
        screen.getByText(translator.t(locale, 'studio.release.reason.snapshotFailed')),
      ).toBeTruthy();
      state.runs['post-merge'] = { state: 'passed' };
      state.release = proof('passed');
      rerender(
        <I18nProvider translator={translator}>
          <StudioPages state={state} page="release" actions={actions} />
        </I18nProvider>,
      );
      const result = (key: string) =>
        document.querySelector(`[data-prerequisite=${key}]`)?.getAttribute('data-result');
      expect(result('snapshot')).toBe('passed');
      expect(result('checks')).toBe('passed');
      expect(button.disabled).toBe(false);
      expect(post).not.toHaveBeenCalled();
    },
  );

  // The server's real pairs: the post-merge run reads `failed` for missing, stale, another
  // commit's, corrupt or locked proof, while the release fact says `unknown`.
  it.each([
    ['unknown', 'failed', 'owed'],
    ['failed', 'failed', 'snapshotFailed'],
    ['running', 'running', 'snapshotRunning'],
  ] as const)(
    'keeps Release blocked while main-check proof is %s, and reads the snapshot row from the same fact',
    (value, run, snapshot) => {
      const state = structuredClone(facts);
      state.runs['post-merge'] = { state: run };
      state.release = proof(value);
      const { post } = draw('release', 'en', state);
      reviewForm();
      const button = screen.getByRole('button', { name: 'Approve and release' });
      expect(button).toHaveProperty('disabled', true);
      const result = (key: string) =>
        document.querySelector(`[data-prerequisite=${key}]`)?.getAttribute('data-result');
      expect(result('checks')).toBe(value);
      expect(result('snapshot')).toBe(snapshot);
      fireEvent.click(button);
      expect(post).not.toHaveBeenCalled();
    },
  );

  it.each(['en', 'es'])(
    'never calls proof that was not taken, or is for another commit, a failed snapshot (%s)',
    (locale) => {
      const state = structuredClone(facts);
      state.runs['post-merge'] = { state: 'failed', output: 'No Snapshot evidence exists' };
      state.release = proof('unknown');
      const { translator } = draw('release', locale, state);
      reviewForm(locale);
      const row = document.querySelector('[data-prerequisite=snapshot]') as HTMLElement;
      expect(row.getAttribute('data-result')).not.toBe('snapshotFailed');
      expect(row.getAttribute('data-result')).toBe('owed');
      expect(row.style.color).not.toBe('var(--error-ink)');
      expect(row.querySelector('dd')?.textContent).toBe(
        translator.t(locale, 'studio.release.reason.owed'),
      );
      expect(
        screen.queryByText(translator.t(locale, 'studio.release.reason.snapshotFailed')),
      ).toBeNull();
      // The first row is not the snapshot's: nothing here is a failure to list first.
      expect(
        document.querySelector('[data-prerequisite]')?.getAttribute('data-prerequisite'),
      ).not.toBe('snapshot');
    },
  );

  it("enables only the person's own release action, and the display itself calls nothing", async () => {
    const state = structuredClone(facts);
    state.runs['post-merge'] = { state: 'passed' };
    state.release = proof('passed');
    const { post } = draw('release', 'en', state);
    post.mockResolvedValueOnce(signed);
    reviewForm();
    expect(post).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Approve and release' });
    expect(button).toHaveProperty('disabled', false);
    expect(screen.getByRole('status').textContent).toBe(
      'Ready for your decision. Nothing releases automatically.',
    );
    fireEvent.click(button);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenNthCalledWith(1, '/api/approve', { kind: 'release' });
    expect(post).toHaveBeenNthCalledWith(2, '/api/run', {
      id: 'deploy',
      server: {
        destination: 'owner@product.test',
        addressKind: 'domain',
        address: 'product.example',
      },
    });
  });

  it('keeps Release disabled for a viewer without the release right even with all facts', () => {
    const state = structuredClone(facts);
    state.runs['post-merge'] = { state: 'passed' };
    state.release = proof('passed');
    state.viewer = { name: 'Reader', role: 'viewer', rights: ['comment'], own: false };
    const { post } = draw('release', 'en', state);
    reviewForm();
    const button = screen.getByRole('button', { name: 'Approve and release' });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.click(button);
    expect(post).not.toHaveBeenCalled();
  });

  it('maps only known facts without mutating them', () => {
    const before = structuredClone(facts);
    expect(devicesProps(facts).classes.flatMap((c) => c.rows.map((r) => r.target))).toEqual([
      'android',
      'ios',
      'web',
    ]);
    expect(devicesProps(facts).lan).toBe('');
    expect(releaseProps(facts)).toEqual({ runs: {} });
    expect(releaseProps({ ...facts, release: proof('failed') })).toEqual({
      runs: {},
      main,
      required: true,
      checks: { commit: main, state: 'failed' },
      snapshot: { commit: main, state: 'failed' },
    });
    expect(releasesProps(facts)).toMatchObject({ servers: [], history: [], stores: [] });
    expect(setupProps(facts).setup.items).toEqual([]);
    expect(facts).toEqual(before);
  });

  it('keeps an old product with merged branches eligible when no snapshot gate was required', () => {
    const state = structuredClone(facts);
    state.plan = {
      brief: null,
      brand: null,
      journeys: [],
      milestones: [],
      changes: [
        {
          id: 'C-001',
          title: 'Old change',
          type: 'feature',
          milestone: 'M1',
          branch: 'change/C-001-old',
          state: 'merged',
          dependsOn: [],
          touches: [],
        },
      ],
    };
    state.release = { commit: main, required: false, state: 'unknown' };
    expect(releaseProps(state)).toEqual({
      runs: {},
      main,
      required: false,
      checks: { commit: main, state: 'unknown' },
      snapshot: { commit: main, state: 'unknown' },
    });
    draw('release', 'en', state);
    reviewForm();
    expect(screen.getByRole('button', { name: 'Approve and release' })).toHaveProperty(
      'disabled',
      false,
    );
    expect(screen.queryByText(/snapshot after merging/i)).toBeNull();
    expect(screen.queryByText(/snapshot is still owed/i)).toBeNull();
  });

  it('sends all three existing build ids and opens Prototype through the container', () => {
    const { post, actions } = draw('devices');
    for (const button of screen.getAllByRole('button', { name: 'Build' })) fireEvent.click(button);
    expect(post.mock.calls).toEqual(
      ['android', 'ios', 'web'].map((target) => ['/api/run', { id: `build:${target}` }]),
    );
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /QR/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'The prototype' }));
    expect(actions.go).toHaveBeenCalledWith('prototype');
  });

  it('keeps deploy explicit and signs before sending the same server fields with its existing id', async () => {
    const state = structuredClone(facts);
    state.runs['post-merge'] = { state: 'passed' };
    state.release = proof('passed');
    const { post } = draw('release', 'en', state);
    post.mockResolvedValueOnce(signed);
    const deploy = screen.getByRole('button', { name: 'Approve and release' });
    expect((deploy as HTMLButtonElement).disabled).toBe(true);
    for (const destination of ['-bad', 'user@host;id', 'two words']) {
      fireEvent.change(screen.getByRole('textbox', { name: 'SSH destination' }), {
        target: { value: destination },
      });
      expect((deploy as HTMLButtonElement).disabled).toBe(true);
    }
    fireEvent.change(screen.getByRole('textbox', { name: 'SSH destination' }), {
      target: { value: 'owner@product.test' },
    });
    fireEvent.click(screen.getByRole('radio', { name: /Only my network/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Address' }), {
      target: { value: 'product.lan' },
    });
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(deploy);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Review destination and address' }));
    fireEvent.click(deploy);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenNthCalledWith(1, '/api/approve', { kind: 'release' });
    expect(post).toHaveBeenCalledWith('/api/run', {
      id: 'deploy',
      server: { destination: 'owner@product.test', addressKind: 'network', address: 'product.lan' },
    });
    expect(screen.queryByText(/5 of 5/)).toBeNull();
  });

  it('asks nothing of an older server without the release fact, and points to ape deploy', () => {
    const state = structuredClone(facts);
    state.runs['post-merge'] = { state: 'passed' };
    const { post } = draw('release', 'en', state);
    reviewForm();
    const deploy = screen.getByRole('button', { name: 'Approve and release' });
    fireEvent.click(deploy);
    expect(post).not.toHaveBeenCalled();
    expect(deploy).toHaveProperty('disabled', true);
    expect(screen.getByRole('status').textContent).toMatch(/unknown here.*ape deploy/);
    expect(screen.getByText('Unknown')).toBeTruthy();
  });

  it('keeps the destination while visiting another built page', () => {
    const { rerender, translator, actions } = draw('release');
    fireEvent.change(screen.getByRole('textbox', { name: 'SSH destination' }), {
      target: { value: 'owner@product.test' },
    });
    const page = (page: StudioPage) => (
      <I18nProvider translator={translator}>
        <StudioPages state={facts} page={page} actions={actions} />
      </I18nProvider>
    );
    rerender(page('work'));
    rerender(page('release'));
    expect(
      (screen.getByRole('textbox', { name: 'SSH destination' }) as HTMLInputElement).value,
    ).toBe('owner@product.test');
  });

  it.each(['release', 'setup'] as const)(
    '%s sends both backup ids without running setup',
    (page) => {
      const { post } = draw(page);
      if (page === 'release') fireEvent.click(screen.getByRole('button', { name: 'Releases' }));
      fireEvent.click(screen.getByRole('button', { name: 'Test' }));
      fireEvent.click(screen.getByRole('button', { name: 'List' }));
      expect(post.mock.calls).toEqual([
        ['/api/run', { id: 'backup-test' }],
        ['/api/run', { id: 'backup-list' }],
      ]);
      if (page === 'setup') {
        expect(screen.getByText(/ape server setup/)).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Set up' })).toBeNull();
      }
    },
  );

  it('shows a command failure and its output rather than a successful deployment', () => {
    draw('release', 'en', {
      ...facts,
      runs: {
        deploy: {
          state: 'failed',
          output: 'host refused',
          durationMs: 1234,
          summary: { key: 'workbench.summary.refused' },
        },
      },
    });
    expect(screen.getByText('Failed')).toBeTruthy();
    expect(screen.getByText('host refused')).toBeTruthy();
    expect(screen.queryByText('Deployed and healthy.')).toBeNull();
  });

  it.each(['devices', 'release', 'setup'] as const)(
    'translates %s controls in Spanish and the pseudo-locale',
    (page) => {
      const es = draw(page, 'es');
      expect(es.container.textContent).not.toMatch(
        /workbench\.|studio\.|Unknown|Approve and release|Builds/,
      );
      es.unmount();
      const pseudo = draw(page, 'en-XA');
      expect(pseudo.container.textContent).not.toMatch(
        /workbench\.|studio\.|Unknown|Approve and release/,
      );
    },
  );
});

describe('the Dev server page', () => {
  it.each([
    ['en', ['App', 'Admin console', 'API']],
    ['es', ['App', 'Consola de administración', 'API']],
  ])('names the app, the console and the API in %s, never by a key', (locale, names) => {
    const running = {
      ...facts,
      stack: {
        state: 'running' as const,
        app: 'http://localhost:4402',
        admin: 'http://localhost:4401',
        api: 'http://localhost:4400',
      },
    };
    const { container } = draw('dev', locale, running);
    for (const name of names) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain('workbench.stack.');
  });
});

describe('built navigation and plan cards', () => {
  it.each(['loop', 'places'] as const)('filters unbuilt places from the %s rail', (form) => {
    const { translator } = draw('dev');
    const railView = render(
      <I18nProvider translator={translator}>
        <StudioRail
          rail={form === 'loop' ? { form, stage: 'brief' } : { form }}
          places={BUILT_PLACES}
          page="dev"
          product={{ ...facts.product, agent: { name: '', line: '' } }}
          collapsed={false}
          onGo={vi.fn()}
        />
      </I18nProvider>,
    );
    const rail = within(railView.container).getByRole('navigation');
    expect(
      within(rail).queryByRole('button', { name: /Issues|Extensions|New project/ }),
    ).toBeNull();
    if (form === 'loop')
      expect(within(rail).getByRole('button', { name: 'Live and learn' })).toHaveProperty(
        'disabled',
        true,
      );
    else expect(within(rail).queryByRole('button', { name: 'Live and learn' })).toBeNull();
    expect(within(rail).getByRole('button', { name: /Release/ })).toBeTruthy();
    // This computer's pages moved to Settings.
    expect(within(rail).queryByRole('button', { name: /devices/i })).toBeNull();
  });

  it('uses plan titles and milestone lanes, including changes without worktrees', () => {
    const change = {
      id: 'C-001',
      title: 'Keep notes',
      milestone: 'first-users',
      type: 'feature',
      dependsOn: [],
      touches: [],
      branch: 'change/C-001',
      state: 'started' as const,
    };
    const state: StudioState = {
      ...facts,
      plan: {
        brief: null,
        brand: null,
        journeys: [],
        milestones: [
          { name: 'M1 Keep', changes: ['C-001'] },
          { name: 'M2 Share', changes: ['C-002'] },
        ],
        changes: [
          change,
          {
            ...change,
            id: 'C-002',
            title: 'Share notes',
            milestone: 'sharing',
            dependsOn: ['C-001'],
            state: 'planned',
          },
        ],
      },
      work: {
        worktrees: [
          {
            change: 'C-001',
            branch: 'branch-name',
            path: '/work',
            ahead: 1,
            behind: 0,
            dirty: 0,
            merge: 'clean',
          },
        ],
        clashes: [],
        merging: null,
      },
    };
    const view = workView(state);
    expect(view.cards.map(({ name, lane, col }) => ({ name, lane, col }))).toEqual([
      { name: 'Keep notes', lane: 'M1 Keep', col: 'building' },
      { name: 'Share notes', lane: 'M2 Share', col: 'planned' },
    ]);
    expect(view.lanes.map((lane) => lane.label)).toEqual(['M1 Keep', 'M2 Share']);
    const mergedTree = structuredClone(state);
    if (mergedTree.work?.worktrees[0]) mergedTree.work.worktrees[0].merge = 'merged';
    expect(workView(mergedTree).stage).toBe('later');
    draw('work', 'en', state);
    expect(screen.getByText('Keep notes')).toBeTruthy();
    expect(screen.queryByText('Share notes')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1 later' }));
    expect(screen.getByText('Share notes')).toBeTruthy();
  });

  it('preserves the roadmap’s milestone names in the grouped Work view', () => {
    const state = structuredClone(facts);
    const entry = {
      type: 'feature',
      dependsOn: [],
      touches: [],
      branch: '',
      state: 'planned' as const,
    };
    state.plan = {
      brief: null,
      brand: null,
      journeys: [],
      milestones: [
        { name: 'M1 Keep', changes: ['C-001', 'C-002'] },
        { name: 'M2 Share', changes: ['C-003', 'C-004'] },
      ],
      changes: [
        { ...entry, id: 'C-001', title: 'Keep notes', milestone: 'first-users' },
        { ...entry, id: 'C-002', title: 'Save drafts', milestone: 'first-users' },
        { ...entry, id: 'C-003', title: 'Share notes', milestone: 'sharing' },
        { ...entry, id: 'C-004', title: 'Invite readers', milestone: 'sharing' },
      ],
    };
    draw('work', 'en', state);
    fireEvent.click(screen.getByRole('radio', { name: 'By milestone' }));
    expect(
      screen.getByRole('button', { name: 'M1 Keep 2 changes' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      screen.getByRole('button', { name: 'M2 Share 2 changes' }).getAttribute('aria-expanded'),
    ).toBe('false');
  });
});
