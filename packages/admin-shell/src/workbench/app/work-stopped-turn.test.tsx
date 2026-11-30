import type { Chat } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopApi, loopFacts } from './test/loop-fixture.tsx';

const at = (s: number) => new Date(Date.UTC(2026, 10, 22, 9, 0, s)).toISOString();
const chat = (extra: Partial<Chat>): Chat => ({
  id: 'work-1',
  title: 'work',
  page: 'work',
  work: 'coding',
  change: 'C-001',
  agent: 'claude',
  state: 'failed',
  messages: [{ from: 'you', text: 'Build the notes list.', at: at(0) }],
  ...extra,
});

function studio(
  current: Chat,
  locale = 'en',
  earlier?: Chat,
  tweak: (facts: ReturnType<typeof loopFacts>) => void = () => {},
) {
  const facts = loopFacts();
  const change = facts.plan?.changes[0];
  if (!change) throw new Error('Missing fixture');
  change.state = 'started';
  facts.work = {
    worktrees: [
      {
        change: 'C-001',
        branch: 'c-001',
        path: 'x',
        ahead: 0,
        behind: 0,
        merge: 'clean',
        dirty: 0,
      },
    ],
    clashes: [],
    merging: null,
  };
  facts.chats = [
    ...(earlier
      ? [
          {
            id: earlier.id,
            title: 'work',
            state: earlier.state,
            agent: 'claude' as const,
            change: 'C-001',
            turn: earlier.turn,
          },
        ]
      : []),
    {
      id: current.id,
      title: 'work',
      state: current.state,
      agent: 'claude',
      change: 'C-001',
      turn: current.turn,
    },
  ];
  tweak(facts);
  const sent = vi.fn();
  const api = loopApi(facts);
  const fetch = async (path: string, init?: RequestInit) => {
    if (path === `/api/chats/${current.id}/send`) {
      sent(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    }
    if (path === `/api/chats/${current.id}`) return Response.json(current);
    return api.fetch(path, init);
  };
  window.history.replaceState(null, '', '#/work');
  render(
    <LoopLocale locale={locale}>
      <StudioApp
        token="t"
        fetch={fetch as typeof globalThis.fetch}
        every={100000}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  return sent;
}

const stopped = chat({
  turn: {
    state: 'ended',
    how: 'failed',
    reason: 'The studio could not identify the agent process.',
    startedAgent: false,
    retried: true,
    endedAt: at(50),
  },
});

it('shows a change whose turn stopped as waiting on you, with its reason and a Retry that sends again', async () => {
  const sent = studio(stopped);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Waiting for you')).toBeTruthy();
  expect(
    row.getByText(/The turn stopped: The studio could not identify the agent process\./),
  ).toBeTruthy();
  expect(row.queryByText('Building')).toBeNull();
  const waiting = screen.getByRole('region', { name: 'Waiting on you' });
  expect(within(waiting).getByRole('button', { name: 'The turn for Notes stopped' })).toBeTruthy();
  fireEvent.click(row.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(sent).toHaveBeenCalledWith({ text: 'Build the notes list.' }));
  expect(sent).toHaveBeenCalledTimes(1);
});

it('opens the change from the waiting line', async () => {
  studio(stopped);
  const waiting = await screen.findByRole('region', { name: 'Waiting on you' });
  fireEvent.click(within(waiting).getByRole('button', { name: 'The turn for Notes stopped' }));
  await waitFor(() => expect(screen.getAllByText(/Notes/).length).toBeGreaterThan(1));
});

it('keeps a running turn as Building and a finished turn out of Waiting on you', async () => {
  studio(chat({ state: 'running', turn: { state: 'running', startedAgent: true } }));
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Building')).toBeTruthy();
  expect(row.queryByRole('button', { name: 'Retry' })).toBeNull();
});

it('reads the stopped words in Spanish', async () => {
  studio(stopped, 'es');
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText(/El turno se detuvo:/)).toBeTruthy();
  expect(row.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
});

it('reads only the latest ended turn of a change: a later finished turn clears the wait', async () => {
  const finished = chat({
    id: 'work-2',
    state: 'idle',
    turn: { state: 'ended', how: 'finished', startedAgent: true, endedAt: at(500) },
  });
  studio(finished, 'en', stopped);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Turn finished')).toBeTruthy();
  expect(row.queryByText('Building')).toBeNull();
  expect(row.getByText('Continue the build')).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull();
});

it('keeps Building while another chat on the change is running, whatever an older turn did', async () => {
  const other = chat({
    id: 'work-3',
    state: 'running',
    turn: { state: 'running', startedAgent: true },
  });
  studio(other, 'en', stopped);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Building')).toBeTruthy();
  expect(row.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull();
});

it('never brings a done change back to waiting for a stopped turn', async () => {
  studio(stopped, 'en', undefined, (facts) => {
    const change = facts.plan?.changes[0];
    if (change) change.state = 'merged';
    if (facts.work)
      facts.work.worktrees[0] = { ...facts.work.worktrees[0], merge: 'merged' } as never;
  });
  await screen.findByRole('button', { name: '1 done' });
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Waiting on you' })).toBeNull();
});

it('offers Retry only to a viewer who may build', async () => {
  studio(stopped, 'en', undefined, (facts) => {
    facts.viewer = { name: 'Ana', role: 'viewer', rights: [], own: true };
  });
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText(/The turn stopped:/)).toBeTruthy();
  expect(row.queryByRole('button', { name: 'Retry' })).toBeNull();
});

it("retries the turn's own message, never a comment made after it", async () => {
  const sent = studio({
    ...stopped,
    messages: [
      ...stopped.messages,
      { from: 'you', text: 'A comment to remember.', at: at(90), comment: true },
    ],
  });
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  fireEvent.click(row.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(sent).toHaveBeenCalledWith({ text: 'Build the notes list.' }));
});

it('shows a turn whose studio died (stored state still running) as stopped, not Building, with Retry', async () => {
  const orphaned = chat({
    state: 'running',
    turn: {
      state: 'ended',
      how: 'failed',
      reason: 'The studio stopped before this turn finished.',
      startedAgent: true,
      endedAt: at(60),
    },
  });
  const earlier = chat({
    id: 'work-0',
    state: 'idle',
    turn: { state: 'ended', how: 'finished', startedAgent: true, endedAt: at(20) },
  });
  const sent = studio(orphaned, 'en', earlier);
  const row = within(await screen.findByRole('article', { name: 'C-001 Notes' }));
  expect(row.getByText('Waiting for you')).toBeTruthy();
  expect(
    row.getByText(/The turn stopped: The studio stopped before this turn finished./),
  ).toBeTruthy();
  expect(row.queryByText('Building')).toBeNull();
  const waiting = screen.getByRole('region', { name: 'Waiting on you' });
  expect(within(waiting).getByRole('button', { name: 'The turn for Notes stopped' })).toBeTruthy();
  fireEvent.click(row.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(sent).toHaveBeenCalledWith({ text: 'Build the notes list.' }));
});
