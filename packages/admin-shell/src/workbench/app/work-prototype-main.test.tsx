import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import type { StudioPage } from '../studio/types.ts';
import { studioActions } from './actions.ts';
import { StudioPages } from './pages.tsx';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';

const onMainWords = 'Built with the prototype on main. If nothing is left to code, mark it built.';

function fixture(state: 'planned' | 'started' | 'merged', onMain: boolean | null) {
  const facts = loopFacts();
  const change = facts.plan?.changes[0];
  const record = facts.versions?.[0];
  const latest = record?.versions.at(-1);
  const approved = record?.approved;
  if (!change || !record || !latest || !approved) throw new Error('Missing fixture');
  change.state = state;
  facts.work = { worktrees: [], clashes: [], merging: null };
  change.latestPrototypeOnMain = onMain;
  return { facts, change, record, latest, approved };
}

function studio(
  facts: ReturnType<typeof loopFacts>,
  write: (path: string, body: unknown) => Promise<unknown> = vi.fn(async () => ({ ok: true })),
  locale = 'en',
) {
  const api = loopApi(facts);
  const fetch = async (path: string, init?: RequestInit) =>
    path === '/api/approve' || path === '/api/save'
      ? Response.json(await write(path, JSON.parse(String(init?.body))))
      : api.fetch(path, init);
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale locale={locale}>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        every={100000}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
}

it('takes a direct completion out of Done until a person approves the newest version', async () => {
  const { facts, change, record, approved, latest } = fixture('merged', true);
  change.completedOnMain = true;
  record.approved = { ...approved, version: 1 };
  // The Prototype page may default to the agent's earlier choice. Work offers the newest.
  if (facts.work)
    facts.work.autopilot = [
      {
        step: 'prototype',
        change: 'C-001',
        version: 1,
        by: 'owner@example.test',
        agent: 'claude',
        at: latest.at,
        commit: latest.commit,
      },
    ];
  const write = vi.fn(async (_path: string, _body: unknown) => {
    record.approved = approved;
    return record;
  });
  studio(facts, write);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Waiting for you')).toBeTruthy();
  const waiting = screen.getByRole('region', { name: 'Waiting on you' });
  expect(within(waiting).getAllByRole('listitem')).toHaveLength(1);
  expect(within(waiting).getByRole('button', { name: 'Review v2 of Notes' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '1 done' })).toBeNull();
  expect(write).not.toHaveBeenCalled();

  fireEvent.click(row.getByRole('button', { name: 'Approve v2' }));
  await screen.findByRole('button', { name: '1 done' });
  expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull();
  expect(screen.queryByText('Waiting for you')).toBeNull();
  expect(write).toHaveBeenCalledExactlyOnceWith('/api/approve', {
    kind: 'prototype',
    change: 'C-001',
    version: 2,
  });
});

it('still waits when Git cannot confirm the newest version’s ancestry', async () => {
  const { facts, change, record, latest } = fixture('merged', null);
  change.completedOnMain = true;
  delete record.approved;
  if (facts.work)
    facts.work.autopilot = [
      {
        step: 'prototype',
        change: 'C-001',
        version: 1,
        by: 'owner@example.test',
        agent: 'claude',
        at: latest.at,
        commit: latest.commit,
      },
    ];
  const write = vi.fn(async () => ({ ok: true }));
  function Pages() {
    const [page, go] = useState<StudioPage>('work');
    return (
      <StudioPages
        state={facts}
        page={page}
        actions={{
          ...studioActions(async (path) => (path === '/api/approve' ? write() : undefined)),
          go,
        }}
      />
    );
  }
  render(
    <LoopLocale>
      <Pages />
    </LoopLocale>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Review v2 of Notes' }));
  expect(await screen.findByText('C-001 · Notes')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Approve v2' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Approve v1' })).toBeNull();
  expect(write).not.toHaveBeenCalled();
});

it.each(['plan', 'worktree', 'merge'] as const)(
  'keeps a merged change Done with a newer draft when the %s facts indicate a merge',
  async (source) => {
    const { facts, change, record, approved, latest } = fixture('merged', null);
    record.approved = { ...approved, version: 1 };
    if (!facts.work) throw new Error('Missing work fixture');
    if (source !== 'plan') change.completedOnMain = true;
    if (source === 'worktree')
      facts.work.worktrees = [
        {
          change: change.id,
          branch: change.branch,
          ahead: 0,
          behind: 0,
          dirty: 0,
          merge: 'merged',
          path: '/tree',
        },
      ];
    if (source === 'merge')
      facts.work.merges = [
        { change: change.id, kind: 'merged', at: latest.at, head: latest.commit, detail: 'Merged' },
      ];
    studio(facts);
    fireEvent.click(await screen.findByRole('button', { name: '1 done' }));
    const row = within(screen.getByRole('article', { name: 'C-001 Notes' }));
    expect(row.getByText('Done')).toBeTruthy();
    expect(row.queryByRole('button', { name: 'Approve v2' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull();
  },
);

it('offers Mark built beside Build in the detail of an idle change with a branch', async () => {
  const { facts, latest } = fixture('started', true);
  const write = vi.fn(async (_path: string, _body: unknown) => ({
    ok: false,
    detail: 'Try again',
  }));
  studio(facts, write);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose C-001 Notes' }));
  expect(screen.getByText(onMainWords)).toBeTruthy();
  const mark = screen.getByRole('button', { name: 'Mark built' });
  if (!mark.parentElement) throw new Error('Missing detail actions');
  const build = within(mark.parentElement).getByRole('button', { name: 'Build' });
  expect(mark.parentElement).toBe(build.parentElement);
  fireEvent.click(mark);
  await screen.findByText('Try again');
  expect(write).toHaveBeenCalledExactlyOnceWith('/api/save', {
    step: 'mark-built',
    change: 'C-001',
    version: latest.version,
    commit: latest.commit,
  });
  fireEvent.click(build);
  expect(screen.getByRole('heading', { name: 'Coding composer' })).toBeTruthy();
});

it('offers Build and Mark built together and records completion only on click', async () => {
  const { facts, change, latest } = fixture('planned', true);
  const write = vi.fn(async (_path: string, _body: unknown) => {
    change.state = 'merged';
    return { ok: true };
  });
  studio(facts, write);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  const build = row.getByRole('button', { name: 'Build' });
  const mark = row.getByRole('button', { name: 'Mark built' });
  expect(mark.parentElement).toBe(build.parentElement);
  expect(row.getByText(onMainWords)).toBeTruthy();
  fireEvent.click(build);
  expect(screen.getByRole('heading', { name: 'Coding composer' })).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(mark);
  await screen.findByRole('button', { name: '1 done' });
  expect(screen.queryByRole('button', { name: 'Mark built' })).toBeNull();
  expect(write).toHaveBeenCalledExactlyOnceWith('/api/save', {
    step: 'mark-built',
    change: 'C-001',
    version: latest.version,
    commit: latest.commit,
  });
});

it('keeps the existing build path for a prototype off main', async () => {
  const { facts } = fixture('planned', false);
  studio(facts);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Ready to build')).toBeTruthy();
  expect(row.queryByText(onMainWords)).toBeNull();
  expect(row.queryByRole('button', { name: 'Mark built' })).toBeNull();
  fireEvent.click(row.getByRole('button', { name: 'Choose C-001 Notes' }));
  expect(screen.getByRole('button', { name: 'Open coding composer' })).toHaveProperty(
    'disabled',
    false,
  );
  expect(screen.queryByRole('button', { name: 'Mark built' })).toBeNull();
});

it('shows the localized Mark built and the refusal from Studio save', async () => {
  const { facts } = fixture('planned', true);
  const write = vi.fn(async (_path: string, _body: unknown) => ({
    ok: false,
    detail: 'Se movió main.',
  }));
  studio(facts, write, 'es');
  expect(
    await screen.findByText(
      'Construido con el prototipo en main. Si no queda nada por programar, márcalo como construido.',
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Marcar como construido' }));
  await waitFor(() => expect(screen.getByText('Se movió main.')).toBeTruthy());
});

it('opens Prototype from a journey and then opens the stopped app’s Dev server', async () => {
  const facts = loopFacts();
  facts.stack.answers = { app: false, admin: false, api: false };
  const actions = studioActions(
    async () => undefined,
    undefined,
    async () => true,
  );
  function Pages() {
    const [page, go] = useState<StudioPage>('journeys');
    return <StudioPages state={facts} page={page} actions={{ ...actions, go }} />;
  }
  render(
    <LoopLocale>
      <Pages />
    </LoopLocale>,
  );
  fireEvent.click(screen.getAllByRole('button', { name: 'Play it' })[0] as HTMLElement);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Dev server' }));
  expect(screen.getByRole('heading', { name: 'Dev server' })).toBeTruthy();
});

it('keeps the version bar’s save action when Prototype has no snapshot transport', async () => {
  const post = vi.fn(async () => ({ ok: true, files: [] }));
  const actions = { ...studioActions(post), snapshot: undefined };
  render(
    <LoopLocale>
      <StudioPages state={loopFacts()} page="prototype" actions={actions} />
    </LoopLocale>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Record version' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/api/save', { step: 'prototype', change: 'C-001' }),
  );
});

it('routes a person’s request to change a saved planning choice to the planning turn', () => {
  const facts = loopFacts();
  if (!facts.work) throw new Error('Missing work fixture');
  facts.work.autopilot = [
    {
      step: 'journeys',
      by: 'owner@example.test',
      agent: 'codex',
      at: '2026-11-03T12:00:00.000Z',
      commit: 'a'.repeat(40),
    },
  ];
  const onStep = vi.fn();
  render(
    <LoopLocale>
      <StudioPages
        state={facts}
        page="journeys"
        actions={studioActions(async () => undefined)}
        onStep={onStep}
      />
    </LoopLocale>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  expect(onStep).toHaveBeenCalledExactlyOnceWith(
    { page: 'journeys', work: 'loop', change: undefined },
    'Change the Journeys choice you made for me.',
  );
});
