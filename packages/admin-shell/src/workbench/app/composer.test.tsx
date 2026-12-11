import type { Chat } from '@buffcore/contracts/workbench';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

const busy = "The agent is still working on this. Your words are kept; send them when it's done.";
const sendingLabel = 'Sending';
const chat = (): Chat => ({
  id: 'brief',
  title: 'brief',
  page: 'brief',
  work: 'loop',
  agent: 'claude',
  state: 'idle',
  messages: [],
});

function fixture(current = chat()) {
  const state = loopFacts();
  state.chats = [current];
  let send: () => Promise<Response> = async () => Response.json({ ok: true });
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path.endsWith('/send')) return send();
    if (path === '/api/chats' && init?.method === 'POST') return Response.json(current);
    return Response.json(path === '/api/studio' ? state : current);
  });
  return {
    state,
    current,
    fetch,
    onSend: (handler: typeof send) => {
      send = handler;
    },
  };
}

function mount(f: ReturnType<typeof fixture>, hash = '#/brief') {
  window.history.replaceState(null, '', hash || '/');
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

async function input() {
  return screen.findByRole('textbox', { name: 'About: Brief' });
}

it.each([403, 409])(
  'keeps refused words and shows the server sentence inside the frame (%s)',
  async (status) => {
    const f = fixture();
    f.onSend(async () => {
      f.current.state = 'running';
      return Response.json({ error: busy }, { status });
    });
    mount(f);
    const box = await input();
    fireEvent.change(box, { target: { value: '  Keep these words  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const notice = await screen.findByText(busy);
    expect(box).toHaveProperty('value', '  Keep these words  ');
    expect(notice.closest('[data-layout]')).toBeTruthy();
    expect(screen.queryByText('Keep these words', { selector: 'p' })).toBeNull();
    if (status === 409) {
      f.current.state = 'idle';
      await waitFor(() => expect(screen.queryByText(busy)).toBeNull());
      expect(box).toHaveProperty('value', '  Keep these words  ');
    }
  },
);

it('keeps words and explains an interrupted send', async () => {
  const f = fixture();
  f.onSend(async () => {
    throw new Error('connection closed');
  });
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Keep my words' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await screen.findByText(/isn't answering/);
  expect(box).toHaveProperty('value', 'Keep my words');
  // Polls go on succeeding (every 25 ms): the sentence stays until a later send to the chat works.
  await new Promise((done) => setTimeout(done, 150));
  expect(screen.getByText(/isn't answering/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send' }).parentElement?.textContent).toContain(
    "isn't answering",
  );
  f.onSend(async () => Response.json({ ok: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(screen.queryByText(/isn't answering/)).toBeNull());
});

it('explains a failed chat read beside Send while the last turn still reads as running', async () => {
  const f = fixture({ ...chat(), state: 'running' });
  const answer = f.fetch.getMockImplementation();
  if (!answer) throw new Error('Missing fixture');
  let offline = false;
  f.fetch.mockImplementation(async (path, init) => {
    if (offline && path === '/api/chats/brief') throw new Error('Offline');
    return answer(path, init);
  });
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Keep this draft' } });
  offline = true;
  const reason = await screen.findByText(/isn't answering/);
  const send = screen.getByRole('button', { name: 'Send' });
  expect(send.parentElement?.contains(reason)).toBe(true);
  fireEvent.click(send);
  expect(box).toHaveProperty('value', 'Keep this draft');
  expect(f.fetch.mock.calls.some(([path]) => path.endsWith('/send'))).toBe(false);
  offline = false;
  f.current.state = 'idle';
  await waitFor(() => expect(send).toHaveProperty('disabled', false));
  await waitFor(() => expect(screen.queryByText(/isn't answering/)).toBeNull());
});

it('waits for the open chat and returns a queued Enter to the draft on request', async () => {
  const f = fixture({ ...chat(), state: 'running' });
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Next request' } });
  const send = screen.getByRole('button', { name: 'Send' });
  expect(send).toHaveProperty('disabled', true);
  fireEvent.click(send);
  fireEvent.keyDown(box, { key: 'Enter' });
  fireEvent.click(screen.getByRole('button', { name: 'Back to the box' }));
  expect(box).toHaveProperty('value', 'Next request');
  expect(f.fetch.mock.calls.some(([path]) => path.endsWith('/send'))).toBe(false);
  f.current.state = 'idle';
  await waitFor(() => expect(send).toHaveProperty('disabled', false));
});

it.each([false, true])(
  'echoes before send resolves and replaces it after polling (new chat: %s)',
  async (fresh) => {
    const f = fixture();
    if (fresh) f.state.chats = [];
    const text = 'Write this sentence';
    if (!fresh) f.current.messages.push({ from: 'you', text, at: '2026-11-06T12:00:00.000Z' });
    let resolve!: (response: Response) => void;
    f.onSend(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    mount(f);
    const box = await input();
    if (!fresh) await screen.findByText(text, { selector: 'p' });
    fireEvent.change(box, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getAllByText(text, { selector: 'p' })).toHaveLength(fresh ? 1 : 2);
    expect(screen.getByText(sendingLabel)).toBeTruthy();
    await waitFor(() => expect(resolve).toBeTypeOf('function'));
    f.current.messages.push({ from: 'you', text, at: '2026-11-06T13:00:00.000Z' });
    f.current.state = 'running';
    // Settled by waiting for what the page shows, never by `await act(async …)`: act returns only
    // once React has no work left, and the studio's 25 ms polls give it new work on every slow pass.
    resolve(Response.json({ ok: true }));
    await waitFor(() => {
      expect(screen.queryByText(sendingLabel)).toBeNull();
      expect(screen.getAllByText(text, { selector: 'p' })).toHaveLength(fresh ? 1 : 2);
    });
    expect(box).toHaveProperty('value', '');
    expect(
      within(screen.getByRole('complementary', { name: 'Your agent' })).getAllByText(text),
    ).toHaveLength(fresh ? 1 : 2);
  },
);

it('opens Plan from the address and preserves navigation across a remount', async () => {
  const f = fixture();
  const ui = mount(f, '#/plan');
  expect(await screen.findByRole('heading', { name: '1 milestone, 1 change' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Brand/ }));
  expect(window.location.hash).toBe('#/brand');
  ui.unmount();
  mount(f, window.location.hash);
  expect(await screen.findByRole('textbox', { name: 'About: Brand' })).toBeTruthy();
  window.location.hash = '#/plan';
  expect(await screen.findByRole('heading', { name: '1 milestone, 1 change' })).toBeTruthy();
});

it.each(['', '#/unknown'])('opens the rail current step without a valid page: %s', async (hash) => {
  const f = fixture();
  if (f.state.plan) f.state.plan.brand = null;
  f.state.chats = [{ ...chat(), id: 'plan', title: 'plan', state: 'running' }];
  mount(f, hash);
  expect(await screen.findByRole('heading', { name: '1 milestone, 1 change' })).toBeTruthy();
  // The heading can paint before useStudioPage's effect writes the address.
  await waitFor(() => expect(window.location.hash).toBe('#/plan'));
  // Once chosen, later file/turn updates must not navigate away from the person's page.
  f.state.chats = [];
  await waitFor(() =>
    expect(f.fetch.mock.calls.filter(([path]) => path === '/api/studio').length).toBeGreaterThan(1),
  );
  expect(screen.getByRole('heading', { name: '1 milestone, 1 change' })).toBeTruthy();
});

it('opens the unfinished step from the files when no chat runs', async () => {
  const f = fixture();
  f.state.chats = [];
  if (f.state.plan) f.state.plan.brand = null;
  mount(f, '');
  expect(await screen.findByRole('heading', { name: 'Three directions' })).toBeTruthy();
});

it('clears a chat refusal once a later send to that chat succeeds', async () => {
  const f = fixture();
  const refused = 'This chat request is invalid.';
  f.onSend(async () => Response.json({ error: refused }, { status: 400 }));
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'First try' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText(refused);
  f.onSend(async () => Response.json({ ok: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(screen.queryByText(refused)).toBeNull());
});

it('drops the echo when the stored message arrives in other words, never showing it twice', async () => {
  const f = fixture();
  f.onSend(async () => {
    f.current.messages = [{ from: 'you', text: 'Hello, studio.', at: new Date().toISOString() }];
    return Response.json({ ok: true });
  });
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Hello, studio' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('Hello, studio.');
  await waitFor(() => expect(screen.queryByText('Hello, studio')).toBeNull());
  expect(screen.getAllByText('Hello, studio.')).toHaveLength(1);
});

/** A brief with its whole text, so the Brief page offers Read the whole brief. */
function withWholeBrief(f: ReturnType<typeof fixture>) {
  if (!f.state.plan?.brief) throw new Error('Missing brief fixture');
  f.state.plan.brief.parts = [{ heading: 'The idea', summary: [], text: 'Write notes' }];
  return f;
}

/** Opens the whole brief's reading sheet and asks for a change from it: its title, as asked. */
async function askFromBrief() {
  fireEvent.click(await screen.findByRole('button', { name: 'Read the whole brief' }));
  const sheet = await screen.findByRole('dialog');
  const about = within(sheet).getAllByRole('heading')[0]?.textContent ?? '';
  fireEvent.click(within(sheet).getByRole('button', { name: 'Ask for a change' }));
  return about;
}

it('asks about the Brief by focusing this chat without sending or starting a turn', async () => {
  const f = withWholeBrief(fixture());
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Small teams' } });
  const about = await askFromBrief();
  expect(about).not.toBe('');
  expect(document.activeElement).toBe(box);
  expect(box).toHaveProperty('value', 'Small teams');
  expect(
    within(screen.getByRole('complementary', { name: 'Your agent' })).getAllByText(about).length,
  ).toBeGreaterThan(0);
  expect(f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  expect(f.current.state).toBe('idle');
  expect(f.current.messages).toEqual([]);
});

it('opens the phone Agent tab before focusing a question about the Brief in this chat', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const f = withWholeBrief(fixture());
  const ui = mount(f);
  try {
    await waitFor(() =>
      expect(ui.container.querySelector('[data-layout]')?.getAttribute('data-layout')).toBe(
        'narrow',
      ),
    );
    expect(screen.queryByRole('textbox', { name: 'About: Brief' })).toBeNull();
    const about = await askFromBrief();
    expect(screen.getByRole('tab', { name: 'Agent' }).getAttribute('aria-selected')).toBe('true');
    const box = await input();
    expect(screen.getByRole('tab', { name: 'Agent' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(box);
    expect(
      within(screen.getByRole('complementary', { name: 'Your agent' })).getAllByText(about).length,
    ).toBeGreaterThan(0);
    expect(f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
    expect(f.current.state).toBe('idle');
  } finally {
    ui.unmount();
    width.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('empties the box the moment Send is pressed and shows the words as sending, then gives them back with the reason on refusal', async () => {
  const f = fixture();
  let answer!: (response: Response) => void;
  f.onSend(() => new Promise<Response>((done) => (answer = done)));
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Make it calmer' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(box).toHaveProperty('value', '');
  const words = await screen.findByText('Make it calmer');
  expect(words.closest('li')?.textContent).toContain('Sending');
  answer(Response.json({ error: busy }, { status: 403 }));
  await waitFor(() => expect(box).toHaveProperty('value', 'Make it calmer'));
  await screen.findByText(busy);
});

it('never loses the words of a failed send: they come back first, then what was typed meanwhile', async () => {
  const f = fixture();
  let answer!: (response: Response) => void;
  f.onSend(() => new Promise<Response>((done) => (answer = done)));
  mount(f);
  const box = await input();
  fireEvent.change(box, { target: { value: 'Make it calmer' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(box).toHaveProperty('value', '');
  fireEvent.change(box, { target: { value: 'And warmer' } });
  answer(Response.json({ error: busy }, { status: 403 }));
  await screen.findByText(busy);
  await waitFor(() => expect(box).toHaveProperty('value', 'Make it calmer\n\nAnd warmer'));
});
