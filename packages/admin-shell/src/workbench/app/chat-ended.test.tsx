import type { Chat } from '@buffcore/contracts/workbench';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

afterEach(() => vi.useRealTimers());

const at = (s: number) => new Date(Date.UTC(2026, 10, 22, 9, 0, s)).toISOString();
const running = (): Chat => ({
  id: 'brief',
  title: 'brief',
  page: 'brief',
  work: 'loop',
  agent: 'claude',
  state: 'running',
  messages: [{ from: 'you', text: 'Start the brief', at: at(0) }],
});

function mount(read: (path: string) => Response | Promise<Response>) {
  window.history.replaceState(null, '', '#/brief');
  const fetch = vi.fn(async (path: string) => read(path));
  render(
    <LoopLocale>
      <StudioApp
        token="t"
        fetch={fetch as typeof globalThis.fetch}
        every={20}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  return fetch;
}

function fixture(current: () => Chat | Error) {
  const state = loopFacts();
  state.chats = [running()];
  return (path: string) => {
    if (path === '/api/studio') return Response.json(state);
    if (path === '/api/version') return Response.json({ news: null, now: null, check: 'on' });
    const chat = current();
    if (chat instanceof Error) throw chat;
    return Response.json(chat);
  };
}

/** The agent's panel says how its turn is going; the rail's foot reads the studio's own list and may lag it. */
const panel = async () => within(await screen.findByRole('complementary'));

it('shows how a turn ended from its record, never still working, after a dropped read', async () => {
  let reads = 0;
  const ended = (): Chat => ({
    ...running(),
    messages: [
      ...running().messages,
      { from: 'agent', text: 'The brief is written.', at: at(5) },
      { from: 'system', text: 'Finished in 12s', at: at(12), end: { seconds: 12 } },
    ],
    // A stored state that never caught up with the record.
    state: 'running',
    turn: {
      state: 'ended',
      how: 'finished',
      startedAgent: true,
      lastMessage: 'The brief is written.',
    },
  });
  mount(
    fixture(() => {
      reads += 1;
      if (reads === 1) return running();
      if (reads <= 3) return new Error('stream dropped');
      return ended();
    }),
  );
  await (await panel()).findByRole('progressbar');
  expect(screen.queryByText(/isn't answering/)).toBeNull();
  await screen.findByText('The brief is written.');
  await waitFor(async () => expect((await panel()).queryByRole('progressbar')).toBeNull());
  // The messages are replaced by the record, not appended: no event shows twice.
  expect(screen.getAllByText('The brief is written.')).toHaveLength(1);
  expect(screen.queryByText(/isn't answering/)).toBeNull();
});

it("says the studio isn't answering only after several reads in a row fail", async () => {
  let reads = 0;
  const fetch = mount(
    fixture(() => {
      reads += 1;
      return reads === 1 ? running() : new Error('offline');
    }),
  );
  await (await panel()).findByRole('progressbar');
  await waitFor(() => expect(reads).toBe(3));
  expect(screen.queryByText(/isn't answering/)).toBeNull();
  await screen.findByText(/isn't answering/);
  expect(reads).toBeGreaterThanOrEqual(4);
  expect(fetch).toHaveBeenCalled();
});

it('reads an older studio without a turn fact as before', async () => {
  const idle: Chat = { ...running(), state: 'idle' };
  let read = 0;
  mount(
    fixture(() => {
      read += 1;
      return idle;
    }),
  );
  await screen.findByRole('textbox', { name: 'About: Brief' });
  // The studio's list still says running until the chat's own read lands: wait for that read, then
  // for the panel to show it, so the check does not depend on which render came first.
  await waitFor(() => expect(read).toBeGreaterThan(0));
  await waitFor(async () => expect((await panel()).queryByRole('progressbar')).toBeNull());
});

it('shows Checking after ten seconds of missed studio reads while the chat still answers', async () => {
  vi.useFakeTimers();
  const state = loopFacts();
  state.chats = [running()];
  let reads = 0;
  mount((path) => {
    if (path !== '/api/studio') return Response.json(running());
    reads += 1;
    if (reads === 1) return Response.json(state);
    throw new Error('offline');
  });
  await act(async () => vi.advanceTimersByTimeAsync(9999));
  expect(within(screen.getByRole('complementary')).getByRole('progressbar')).toBeTruthy();
  expect(reads).toBeGreaterThan(3);
  expect(screen.queryByText('Checking…')).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(screen.getByText('Checking…')).toBeTruthy();
  expect(screen.queryByText(/isn't answering/)).toBeNull();
});
