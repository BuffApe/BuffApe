import type { Chat } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { settle } from './test/settle.ts';

const question = 'Which feels closer to your app, Warm or Bold?';
const waiting = { question, at: '2026-12-01T10:00:00.000Z', turn: 'turn-1' };
const chat = (page: string, extra: Partial<Chat> = {}): Chat => ({
  id: page,
  title: page,
  page,
  work: 'loop',
  agent: 'claude',
  state: 'idle',
  messages: [
    { from: 'you', text: 'Make three starters.', at: '2026-12-01T09:59:00.000Z' },
    { from: 'agent', text: `Three starters are ready.\n${question}`, at: waiting.at },
  ],
  ...extra,
});

function fixture(chats: Chat[]) {
  const state = loopFacts();
  state.chats = chats;
  const sent: string[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/studio') return Response.json(state);
    const found = chats.find((c) => path.startsWith(`/api/chats/${c.id}`));
    if (path.endsWith('/send') && found) {
      sent.push(JSON.parse(String(init?.body)).text);
      delete found.waiting;
      found.state = 'running';
      return Response.json({ ok: true });
    }
    return Response.json(found ?? chats[0]);
  });
  return { state, fetch, sent };
}

function mount(f: ReturnType<typeof fixture>, hash: string) {
  window.history.replaceState(null, '', hash);
  return render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={f.fetch as typeof fetch}
        every={25}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
}

const banner = () => screen.queryByText('Waiting for your direction');
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('quotes the question of this step’s own chat, two lines at most, and goes once the person answers', async () => {
  const f = fixture([chat('brand', { waiting, work: 'design' })]);
  const ui = mount(f, '#/brand');
  try {
    expect(await screen.findByText('Waiting for your direction')).toBeTruthy();
    const quoted = screen.getByText(`Claude Code asks: “${question}”`);
    expect(quoted.getAttribute('title')).toBe(question);
    expect(quoted.style.webkitLineClamp).toBe('2');
    expect(quoted.style.overflow).toBe('hidden');
    // The agent panel's last message shows the question too.
    const panel = screen.getByRole('complementary', { name: 'Your agent' });
    expect(within(panel).getByText(/Warm or Bold\?/)).toBeTruthy();

    const box = await screen.findByRole('textbox', { name: 'About: Brand' });
    fireEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(document.activeElement).toBe(box);
    expect(f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
    fireEvent.change(box, { target: { value: 'Warm' } });
    await settle(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })));
    // The answer goes as the person wrote it: the agent already has its own question.
    expect(f.sent).toEqual(['Warm']);
    await waitFor(() => expect(banner()).toBeNull());
  } finally {
    ui.unmount();
  }
});

it('shows nothing while the turn runs, without a question, or for another step’s chat', async () => {
  const running = fixture([chat('brief', { waiting, state: 'running' })]);
  let ui = mount(running, '#/brief');
  await screen.findByRole('textbox', { name: 'About: Brief' });
  expect(banner()).toBeNull();
  ui.unmount();

  const none = fixture([chat('brief')]);
  ui = mount(none, '#/brief');
  await screen.findByRole('textbox', { name: 'About: Brief' });
  expect(banner()).toBeNull();
  ui.unmount();

  const elsewhere = fixture([chat('brief'), chat('plan', { waiting })]);
  ui = mount(elsewhere, '#/brief');
  await screen.findByRole('textbox', { name: 'About: Brief' });
  await settle(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(banner()).toBeNull();
  ui.unmount();
});

it('a planning step asks in its own card instead of the banner', async () => {
  const f = fixture([chat('brief', { waiting, work: 'planning' })]);
  const ui = mount(f, '#/brief');
  try {
    const card = await screen.findByRole('region', { name: 'Your turn' });
    expect(within(card).getByRole('heading', { name: question })).toBeTruthy();
    // With no recommendation, the person writes their own answer.
    expect(within(card).getByRole('button', { name: 'Write your answer' })).toBeTruthy();
    expect(banner()).toBeNull();
  } finally {
    ui.unmount();
  }
});

it('opens the phone Agent tab, then puts the cursor in the answer box', async () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const f = fixture([chat('brand', { waiting, work: 'design' })]);
  const ui = mount(f, '#/brand');
  try {
    await waitFor(() =>
      expect(ui.container.querySelector('[data-layout]')?.getAttribute('data-layout')).toBe(
        'narrow',
      ),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Answer' }));
    expect(screen.getByRole('tab', { name: 'Agent' }).getAttribute('aria-selected')).toBe('true');
    const box = await screen.findByRole('textbox', { name: 'About: Brand' });
    expect(document.activeElement).toBe(box);
    expect(f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  } finally {
    ui.unmount();
  }
});
