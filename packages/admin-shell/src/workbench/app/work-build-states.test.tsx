import type { StudioState } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AgentPanel } from '../studio/frame/AgentPanel.tsx';
import type { ControlledAgent, TurnMessage } from '../studio/frame/panelControls.ts';
import type { StudioPage } from '../studio/types.ts';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';
import { workView } from './work.ts';

const commit = 'a'.repeat(40);

function withTree(state: StudioState, merge: 'merged' | 'clean', change = 'C-001') {
  state.work = {
    worktrees: [
      { change, branch: `change/${change}`, path: '/w', ahead: 1, behind: 0, merge, dirty: 0 },
    ],
    clashes: [],
    merging: null,
  };
  return state;
}

function draw(
  state: StudioState,
  post: Parameters<typeof studioActions>[0] = async () => undefined,
) {
  const actions = studioActions(post);
  function Pages() {
    const [page, go] = useState<StudioPage>('work');
    actions.go = go;
    return <StudioPages state={state} page={page} actions={actions} />;
  }
  render(
    <LoopLocale locale="en">
      <Pages />
    </LoopLocale>,
  );
  return actions;
}

describe('a merged change takes its checks from main, not its old branch run', () => {
  it('shows Done with no red when its branch run failed and main has no proof yet', () => {
    const state = withTree(loopFacts(), 'merged');
    state.runs['change:C-001'] = { state: 'failed' };
    // The post-merge run reads failed for a missing proof as well: it never says main's checks fail.
    state.runs['post-merge'] = { state: 'failed' };
    state.release = { commit, required: true, state: 'unknown' };
    expect(workView(state).cards[0]).toMatchObject({ col: 'done', checks: undefined });
    draw(state);
    fireEvent.click(screen.getByRole('button', { name: '1 done' }));
    const card = screen.getByRole('article', { name: /^C-001 / });
    expect(card.textContent).not.toContain('Checks failed');
  });
  it('shows the red mark only when main’s own checks fail now', () => {
    const state = withTree(loopFacts(), 'merged');
    state.release = { commit, required: true, state: 'failed' };
    expect(workView(state).cards[0]).toMatchObject({ col: 'done', checks: 'failed' });
    state.release = { commit, required: true, state: 'passed' };
    expect(workView(state).cards[0]).toMatchObject({ col: 'done', checks: 'passed' });
  });
  it('keeps the failed state of a change that is not merged', () => {
    const state = withTree(loopFacts(), 'clean');
    state.runs['change:C-001'] = { state: 'failed' };
    state.release = { commit, required: true, state: 'passed' };
    expect(workView(state).cards[0]).toMatchObject({ col: 'checks', checks: 'failed' });
  });
  it('shows Done from main even while an unmerged worktree remains', () => {
    const state = withTree(loopFacts(), 'clean');
    const entry = state.plan?.changes[0];
    if (!entry) throw new Error('fixture');
    entry.state = 'merged';
    state.runs['change:C-001'] = { state: 'failed' };
    draw(state);
    fireEvent.click(screen.getByRole('button', { name: '1 done' }));
    const card = within(screen.getByRole('article', { name: /^C-001 / }));
    expect(card.getByText('Done')).toBeTruthy();
    expect(card.queryByRole('button', { name: 'Merge' })).toBeNull();
    expect(card.queryByText('Checks failed')).toBeNull();
  });
});

describe('a change in Building never says Not started', () => {
  const sub = () => screen.getByRole('article', { name: /^C-001 / }).textContent ?? '';
  it.each([
    ['no run', undefined],
    ['a passing run', { state: 'passed' as const }],
    ['a running run', { state: 'running' as const }],
  ])('with %s', (_name, run) => {
    const state = withTree(loopFacts(), 'clean');
    if (run) state.runs['change:C-001'] = run;
    expect(workView(state).cards[0]?.col).toBe('building');
    draw(state);
    expect(sub()).toContain('Building');
    expect(sub()).not.toContain('Not started');
  });
  it('with a failing run it is a Checks card, with the failure and no Not started', () => {
    const state = withTree(loopFacts(), 'clean');
    state.runs['change:C-001'] = { state: 'failed' };
    draw(state);
    expect(sub()).toContain('Checks failed');
    expect(sub()).not.toContain('Not started');
  });
  it('puts an unstarted change in the current milestone next', () => {
    const state = withTree(loopFacts(), 'clean', 'C-002');
    const approved = state.versions?.[0];
    if (!approved) throw new Error('fixture');
    state.versions?.push({ ...approved, change: 'C-009' });
    state.plan?.changes.push({
      ...(state.plan.changes[0] as NonNullable<StudioState['plan']>['changes'][number]),
      id: 'C-009',
      title: 'Untouched',
      state: 'planned',
    });
    draw(state);
    expect(screen.getByRole('article', { name: /^C-009 / }).textContent).toContain('Next up');
  });
});

describe('dependencies use the completed changes that main reports', () => {
  it('keeps a dependency blocked when its merged worktree has no plan entry', () => {
    const state = withTree(loopFacts(), 'merged', 'C-099');
    const change = state.plan?.changes[0];
    if (!change) throw new Error('fixture');
    change.state = 'planned';
    change.dependsOn = ['C-099'];
    draw(state);
    const row = within(screen.getByRole('article', { name: /^C-001 / }));
    expect(row.getByText('Blocked')).toBeTruthy();
    expect(row.queryByText('Next up')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1 done' }));
    expect(within(screen.getByRole('article', { name: /^C-099 / })).getByText('Done')).toBeTruthy();
  });

  it.each([true, false])('places the chain with an approved second change: %s', (approved) => {
    const state = loopFacts();
    const first = state.plan?.changes[0];
    const version = state.versions?.[0];
    if (!state.plan || !first || !version) throw new Error('fixture');
    // This is the server's result after merging C-001 and deleting its branch.
    state.work = { worktrees: [], clashes: [], merging: null };
    state.plan.changes = [
      { ...first, state: 'merged' },
      ...[
        { id: 'C-002', title: 'Replies', milestone: 'First', dependsOn: ['C-001'] },
        { id: 'C-003', title: 'Alerts', milestone: 'First', dependsOn: ['C-002'] },
        { id: 'C-004', title: 'Search', milestone: 'Second', dependsOn: ['C-001'] },
        { id: 'C-005', title: 'History', milestone: 'Second', dependsOn: ['C-002'] },
        { id: 'C-006', title: 'Labels', milestone: 'Second', dependsOn: [] },
      ].map((entry) => ({
        ...first,
        state: 'planned' as const,
        branch: `change/${entry.id}`,
        ...entry,
      })),
    ];
    state.plan.milestones = [
      { name: 'First', changes: ['C-001', 'C-002', 'C-003'] },
      { name: 'Second', changes: ['C-004', 'C-005', 'C-006'] },
    ];
    state.versions = ['C-003', 'C-004', 'C-005', ...(approved ? ['C-002'] : [])].map((change) => ({
      ...version,
      change,
    }));
    draw(state);
    const card = (id: string) => screen.getByRole('article', { name: new RegExp(`^${id} `) });
    const shows = (id: string, text: string) =>
      expect(within(card(id)).getByText(text)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '1 done' }));
    shows('C-001', 'Done');
    shows('C-002', approved ? 'Next up' : 'Blocked');
    shows('C-002', approved ? 'Ready to build' : 'Open the prototype');
    shows('C-003', 'Blocked');
    expect(card('C-003').querySelector('[data-work-next]')?.textContent).toBe(
      'Waits for “Replies”',
    );
    shows('C-004', 'Next up');
    shows('C-004', 'Ready to build');
    fireEvent.click(screen.getByRole('button', { name: '1 later' }));
    shows('C-005', 'Later');
    shows('C-006', 'Blocked');
    shows('C-006', 'Open the prototype');
  });
});

describe('approvals open the change’s Prototype step from Work', () => {
  function waiting() {
    const state = withTree(loopFacts(), 'clean', 'C-099');
    const record = state.versions?.[0];
    if (!record) throw new Error('fixture');
    delete record.approved;
    return { state, change: record.change, version: record.versions.at(-1)?.version ?? 1 };
  }
  it('signs inline through the same request and refreshes the waiting row in Work', async () => {
    const { state, change, version } = waiting();
    const approved = loopFacts().versions?.[0]?.approved;
    const record = state.versions?.[0];
    if (!record || !approved) throw new Error('fixture');
    const api = loopApi(state);
    const approve = vi.fn(async (_body: string) => {
      record.approved = approved;
      return Response.json(record);
    });
    const fetch = (path: string, init?: RequestInit) =>
      path === '/api/approve' ? approve(String(init?.body)) : api.fetch(path, init);
    window.history.replaceState(null, '', '#/work');
    render(
      <LoopLocale>
        <StudioApp
          token="test"
          fetch={fetch as typeof globalThis.fetch}
          every={100000}
          dark={false}
          onDark={() => {}}
        />
      </LoopLocale>,
    );
    const row = within(await screen.findByRole('article', { name: `${change} Notes` }));
    expect(approve).not.toHaveBeenCalled();
    fireEvent.click(row.getByRole('button', { name: `Approve v${version}` }));
    await waitFor(() =>
      expect(row.queryByRole('button', { name: `Approve v${version}` })).toBeNull(),
    );
    expect(approve).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify({ kind: 'prototype', change, version }),
    );
    expect(window.location.hash).toBe('#/work');
    expect(row.queryByText('Waiting for you')).toBeNull();
    expect(row.getByRole('button', { name: `Choose ${change} Notes` })).toBeTruthy();
  });

  it('shows the server’s refusal on the same waiting row and leaves it openable', async () => {
    const { state, change, version } = waiting();
    const post = vi.fn(async () => ({ error: 'The recorded version moved.' }));
    draw(state, post);
    const row = within(screen.getByRole('article', { name: `${change} Notes` }));
    fireEvent.click(row.getByRole('button', { name: `Approve v${version}` }));
    expect((await row.findByRole('status')).textContent).toBe('The recorded version moved.');
    expect(row.getByText('Waiting for you')).toBeTruthy();
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/approve', {
      kind: 'prototype',
      change,
      version,
    });
    fireEvent.click(row.getByRole('button', { name: `Choose ${change} Notes` }));
    expect(screen.getByText(`${change} · Notes`)).toBeTruthy();
  });

  it('opens the unapproved look and records the approval only through the approval route', async () => {
    const { state, change, version } = waiting();
    const post = vi.fn(async () => ({ error: 'refused' }));
    draw(state, post);
    const row = screen.getByRole('article', { name: `${change} Notes` });
    expect(within(row).getByText('Waiting for you')).toBeTruthy();
    fireEvent.click(within(row).getByRole('button', { name: `Choose ${change} Notes` }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: `Approve v${version}` }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith('/api/approve', { kind: 'prototype', change, version });
  });
  it('lists nothing for a look already approved (the no-approval case)', () => {
    const state = withTree(loopFacts(), 'clean', 'C-099');
    draw(state);
    expect(screen.queryByText('Approve the prototype')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Approve v/ })).toBeNull();
  });
  it('lists no approval for a merged change', () => {
    const { state } = waiting();
    state.work = { ...(state.work as NonNullable<StudioState['work']>), worktrees: [] };
    for (const entry of state.plan?.changes ?? []) entry.state = 'merged';
    draw(state);
    fireEvent.click(screen.getByRole('button', { name: '1 done' }));
    expect(screen.queryByText('Approve the prototype')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Approve v/ })).toBeNull();
  });
});

describe('an agent’s reply choice is a message, never an approval', () => {
  it('sends chat text through the chat door and never touches the approval route', async () => {
    const post = vi.fn(async (..._args: unknown[]) => ({}));
    const actions = studioActions(post);
    const refused: TurnMessage = {
      from: 'system',
      text: '',
      agent: 'claude',
      tool: { verb: 'read', targets: ['design/welcome.md'], refused: true },
    };
    const agent: ControlledAgent = {
      name: 'Claude Code',
      about: 'Brief',
      running: false,
      messages: [refused],
      turn: { onSay: (text) => actions.send('chat-1', text) },
    };
    render(
      <LoopLocale locale="en">
        <AgentPanel agent={agent} where="this computer" />
      </LoopLocale>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0]?.[0]).toBe('/api/chats/chat-1/send');
    expect(post.mock.calls.some(([p]) => String(p).startsWith('/api/approve'))).toBe(false);
  });
});
