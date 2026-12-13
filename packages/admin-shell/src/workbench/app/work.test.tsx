import { type StudioState, studioStateSchema } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { releasePrerequisites } from '../studio/run/release-prerequisites.ts';
import { studioActions } from './actions.ts';
import { StudioRoot } from './mount.tsx';
import { StudioPages } from './pages.tsx';
import { releaseProps } from './run.ts';
import { withdrawable, workView } from './work.ts';

/** What the Release page's post-merge snapshot row reads from this state. */
const snapshotRow = (state: StudioState) =>
  releasePrerequisites(
    releaseProps(state),
    { destination: 'owner@product.test', addressKind: 'domain', address: 'product.example' },
    true,
    true,
  ).find((row) => row.key === 'snapshot')?.reason;

function facts(): StudioState {
  return {
    product: { name: 'Example', branch: 'main' },
    agents: {
      file: { default: 'codex', work: { validation: 'claude' }, level: 'guide' },
      found: [],
    },
    stack: { state: 'stopped', app: '', admin: '', api: '' },
    runs: {},
    seeds: [],
    work: {
      worktrees: [
        {
          change: 'C-001',
          branch: 'change/C-001-first',
          path: '/work/first',
          ahead: 1234,
          behind: 2,
          merge: 'unknown',
          dirty: 3,
        },
        {
          change: 'C-002',
          branch: 'change/C-002-second',
          path: '/work/second',
          ahead: 2,
          behind: 0,
          merge: 'conflict',
          dirty: 0,
        },
        {
          change: 'C-003',
          branch: 'change/C-003-third',
          path: '/work/third',
          ahead: 0,
          behind: 1,
          merge: 'merged',
          dirty: 0,
        },
      ],
      clashes: [{ a: 'C-001', b: 'C-002', shared: ['people'] }],
      merging: null,
    },
  };
}

function draw(state: StudioState, locale = 'en', onGo = vi.fn()) {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  const actions = studioActions(vi.fn());
  actions.go = onGo;
  return render(
    <I18nProvider translator={translator}>
      <StudioPages state={state} page="work" actions={actions} />
    </I18nProvider>,
  );
}

describe('Work from studio facts', () => {
  it.each([
    ['en', 'Checks failed', 'Not started'],
    ['es', 'Comprobaciones fallidas', 'Sin empezar'],
  ])('keeps a failed check on the Checks card in %s', (locale, failed, notStarted) => {
    const state = facts();
    state.runs['change:C-001'] = { state: 'failed', output: '$ pnpm test\nlast failure' };
    expect(workView(state).cards[0]).toMatchObject({ col: 'checks', checks: 'failed' });
    draw(state, locale);
    const card = screen.getByRole('article', { name: /^C-001 / });
    if (!card) throw new Error('fixture');
    expect(card.textContent).toContain(failed);
    expect(card.textContent).not.toContain(notStarted);
    state.runs['change:C-001'] = { state: 'passed' };
    expect(workView(state).cards[0]?.checks).toBeUndefined();
    state.runs['change:C-003'] = { state: 'failed' };
    expect(workView(state).cards[2]).toMatchObject({ col: 'done', checks: undefined });
  });
  it('offers the ship ask only after a passing snapshot of the merged main', () => {
    const state = facts();
    for (const tree of state.work?.worktrees ?? []) tree.merge = 'merged';
    // A prototype snapshot cannot satisfy an explicitly requested post-merge gate.
    state.runs.snapshot = { state: 'passed' };
    state.runs['post-merge'] = { state: 'failed' };
    expect(workView(state).waiting).toEqual([]);
    expect(snapshotRow(state)).toBe('snapshotFailed');
    for (const status of ['running', 'failed', 'passed'] as const) {
      state.runs['post-merge'] = { state: status };
      state.release = { commit: 'a'.repeat(40), required: true, state: status };
      expect(workView(state).waiting.length).toBe(status === 'passed' ? 1 : 0);
      expect(workView(state).cards.every((card) => card.checks === status)).toBe(true);
      expect(snapshotRow(state)).toBe(
        { running: 'snapshotRunning', failed: 'snapshotFailed', passed: 'passed' }[status],
      );
    }
    const go = vi.fn();
    draw(state, 'en', go);
    fireEvent.click(screen.getByRole('button', { name: /Release Example: every check passed/ }));
    expect(go).toHaveBeenCalledWith('release');
  });

  it('holds only the waiting change its own Merge, and does not hide the ship ask', () => {
    const state = facts();
    for (const tree of state.work?.worktrees ?? [])
      Object.assign(tree, { merge: 'clean', dirty: 0 });
    const waiting = {
      change: 'C-001',
      head: 'a'.repeat(40),
      kind: 'waiting' as const,
      at: '2026-11-12T10:00:00.000Z',
      detail: 'Waiting for the host to merge.',
    };
    if (state.work) state.work.merges = [waiting];
    const view = workView(state, { merge: vi.fn() });
    expect(view.cards.map((card) => [card.id, card.canMerge, card.merging])).toEqual([
      ['C-001', false, true],
      ['C-002', true, false],
      ['C-003', true, false],
    ]);
    // The lock is not held: no queue line, and every merged change still offers the ship ask.
    expect(view.first?.queue).toBeUndefined();
    for (const tree of state.work?.worktrees ?? []) tree.merge = 'merged';
    state.runs['post-merge'] = { state: 'passed' };
    expect(workView(state).waiting).toHaveLength(1);
  });
  it("offers Withdraw only for Autopilot's wait, never for a person's own merge request", () => {
    const state = facts();
    const waiting = {
      change: 'C-001',
      head: 'a'.repeat(40),
      kind: 'waiting' as const,
      at: '2026-11-12T10:00:00.000Z',
      detail: 'Waiting for the host to merge.',
    };
    if (state.work) state.work.merges = [waiting];
    expect(withdrawable(state, 'C-001')).toBe(false);
    if (state.work) state.work.merges = [{ ...waiting, automatic: true }];
    expect(withdrawable(state, 'C-001')).toBe(true);
    expect(withdrawable(state, 'C-002')).toBe(false);
  });
  it('offers a waiting change its Merge again only once the wait is marked old enough', () => {
    const state = facts();
    for (const tree of state.work?.worktrees ?? [])
      Object.assign(tree, { merge: 'clean', dirty: 0 });
    const waiting = {
      change: 'C-001',
      head: 'a'.repeat(40),
      kind: 'waiting' as const,
      at: '2026-11-12T10:00:00.000Z',
      detail: 'Waiting for the host to merge. Asked 10:00.',
    };
    const first = () => workView(state, { merge: vi.fn() }).cards[0];
    if (state.work) state.work.merges = [waiting];
    expect(first()).toMatchObject({ id: 'C-001', canMerge: false, merging: true });
    if (state.work) state.work.merges = [{ ...waiting, again: true }];
    // Still a waiting card (the wait line shows), with its own button back; never the lock.
    expect(first()).toMatchObject({ id: 'C-001', canMerge: true, merging: true });
    expect(workView(state, { merge: vi.fn() }).first?.queue).toBeUndefined();
    // Without the right to merge the card offers nothing.
    expect(workView(state).cards[0]?.canMerge).toBe(false);
  });
  it('offers no Merge on an old wait while a merge lock is held (a stopped merge leaves its file)', () => {
    const state = facts();
    for (const tree of state.work?.worktrees ?? [])
      Object.assign(tree, { merge: 'clean', dirty: 0 });
    if (state.work) {
      state.work.merging = 'C-001';
      state.work.merges = [
        {
          change: 'C-001',
          head: 'a'.repeat(40),
          kind: 'waiting',
          again: true,
          at: '2026-11-12T10:00:00.000Z',
          detail: 'Waiting for the host to merge. Asked 10:00.',
        },
      ];
    }
    const view = workView(state, { merge: vi.fn() });
    expect(view.cards[0]).toMatchObject({ id: 'C-001', canMerge: false, merging: true });
    expect(view.first?.queue).toEqual({ merging: 'C-001' });
  });
  it('maps facts without inventing checks, running agents, merge rights or a queue', () => {
    const state = facts();
    const before = structuredClone(state);
    const view = workView(state);
    expect(view.first?.worktrees).toEqual(state.work?.worktrees);
    expect(view.cards.map((card) => card.col)).toEqual(['building', 'building', 'done']);
    expect(view.cards[0]).toMatchObject({ clash: true, note: { k: 'behind', count: 2 } });
    expect(view.cards.every((card) => !card.checks && !card.agent && !card.canMerge)).toBe(true);
    expect(view.first?.queue).toBeUndefined();
    expect(view.coder).toBe('codex');
    expect(view.validator).toBe('claude');
    expect(state).toEqual(before);
  });

  it('says why a merged worktree was kept and lists other worktrees read-only', () => {
    const state = facts();
    if (!state.work?.worktrees[2]) throw new Error('fixture');
    state.work.worktrees[2].kept = 'inUse';
    state.work.others = [
      { path: '/repo/.ape/worktrees/W1', branch: 'w1/build' },
      { path: '/repo/detached' },
    ];
    expect(studioStateSchema.parse(state).work?.others).toHaveLength(2);
    const { container } = draw(state);
    expect(container.textContent).toContain('Kept: a turn or another program is using it.');
    const others = screen.getByText('Other worktrees', { selector: 'summary' });
    expect(others.closest('details')?.open).toBe(false);
    for (const text of ['w1/build', '/repo/.ape/worktrees/W1', 'No branch', 'ape worktrees clean'])
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    const panel = others.closest('details') as HTMLElement;
    expect(within(panel).queryByRole('button', { name: /remove|clean/i })).toBeNull();
  });

  it('keeps worktree facts in a collapsed section and shows both clash ids', () => {
    const { container } = draw(facts());
    const worktrees = screen.getByText('Worktrees', { selector: 'summary' });
    expect(worktrees.closest('details')?.open).toBe(false);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(container.textContent).toContain('C-001 and C-002 both touch people.');
    expect(container.textContent).toContain('1,234 ahead');
    expect(container.textContent).toContain('Uncommitted work (3)');
    for (const text of ['/work/first', 'Unknown', 'Conflicts with main', 'In main'])
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    expect(screen.queryByText('Merges cleanly')).toBeNull();
    expect(screen.queryByText('Merge queue')).toBeNull();
    for (const card of screen.getAllByRole('article'))
      expect(within(card).queryByRole('button', { name: 'Merge' })).toBeNull();
  });

  it.each([
    ['en', 'screen people, table people, and service people', 'migration'],
    ['es', 'la pantalla people, la tabla people y el servicio people', 'migración'],
  ])(
    'names every shared entity by its kind in %s without claiming a migration',
    (locale, shared, migration) => {
      const state = facts();
      if (!state.work?.clashes[0]) throw new Error('fixture');
      state.work.clashes[0].entities = [
        { kind: 'screen', name: 'people' },
        { kind: 'table', name: 'people' },
        { kind: 'service', name: 'people' },
      ];
      const parsed = studioStateSchema.parse(state);
      expect(workView(parsed).first?.clashes?.[0]?.entities).toEqual(
        state.work.clashes[0].entities,
      );
      const { container } = draw(parsed, locale);
      expect(container.textContent).toContain(shared);
      expect(container.textContent).not.toContain(migration);
      expect(container.textContent).toContain('C-001');
      expect(container.textContent).toContain('C-002');
    },
  );

  it('keeps a dirty zero-ahead change on the building board', () => {
    const state = facts();
    if (!state.work?.worktrees[0]) throw new Error('fixture');
    Object.assign(state.work.worktrees[0], { ahead: 0, dirty: 1, merge: 'clean' });
    expect(workView(state).cards[0]).toMatchObject({ col: 'building', clash: true });
  });

  it('shows every clash and only shows a merge in progress when the fact says so', () => {
    const state = facts();
    if (!state.work) throw new Error('fixture');
    state.work.clashes.push({ a: 'C-002', b: 'C-003', shared: ['mail'] });
    state.work.merging = 'C-002';
    expect(workView(state).cards[1]?.merging).toBe(true);
    expect(workView(state).cards[1]?.col).toBe('checks');
    const { container } = draw(state);
    expect(container.textContent).toContain('C-002 and C-003 both touch mail.');
    expect(container.textContent).toContain('ape change C-002 --check');
    expect(container.textContent).not.toContain('Next: ,');
  });

  it('keeps the optional API compatible and displays unavailable work as unknown', () => {
    const state = facts();
    delete state.work;
    expect(studioStateSchema.parse(state).work).toBeUndefined();
    draw(state);
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(screen.queryByText('Merges cleanly')).toBeNull();
  });

  it('rejects malformed work facts at the shared network edge', () => {
    const state = facts();
    if (!state.work?.worktrees[0]) throw new Error('fixture');
    state.work.worktrees[0].dirty = 0.5;
    expect(studioStateSchema.safeParse(state).success).toBe(false);
    state.work.worktrees[0].dirty = 0;
    expect(
      studioStateSchema.safeParse({ ...state, work: { ...state.work, merging: 1 } }).success,
    ).toBe(false);
  });

  it('renders an empty worktree set without sample changes or a sample merge queue', () => {
    const state = facts();
    state.work = { worktrees: [], clashes: [], merging: null };
    const { container } = draw(state);
    expect(container.textContent).toContain('No changes yet.');
    expect(screen.queryByText('Worktrees', { selector: 'summary' })).toBeNull();
    expect(container.textContent).not.toMatch(/C-00\d|Merges cleanly|Merge queue/);
  });

  it.each(['es', 'en-XA'])('translates factual states and formats counts in %s', (locale) => {
    const { container } = draw(facts(), locale);
    expect(container.textContent).not.toContain('Uncommitted work');
    expect(container.textContent).not.toContain('Conflicts with main');
    expect(container.textContent).not.toContain('Unknown');
    expect(container.textContent).toContain('/work/first');
    expect(container.textContent).not.toMatch(/studio\.(later|frame|work)\.|admin\.status/);
  });

  it('navigates from the live Work page to Plan through the studio rail', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(JSON.stringify(facts())));
    render(<StudioRoot token="local" fetch={fetch as typeof globalThis.fetch} />);
    await screen.findAllByText('Example');
    fireEvent.click(screen.getByRole('button', { name: /^Work/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Work/ }));
    expect(screen.getByText('/work/first')).toBeTruthy();
    // Besides the version notice's own read (C3), only the studio's facts.
    expect(fetch.mock.calls.every(([url]) => url === '/api/studio' || url === '/api/version')).toBe(
      true,
    );
  });
});
