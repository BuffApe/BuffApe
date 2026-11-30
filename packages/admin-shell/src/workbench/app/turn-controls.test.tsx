import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { at, bodies, click, fixture, poll, queue } from './test/turn-fixture.tsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  try {
    cleanup();
  } finally {
    vi.useRealTimers();
  }
});

it('posts an empty Stop first; Keep waiting sends nothing; only Clear confirms', async () => {
  const f = await fixture();
  await click('Stop this turn');
  expect(screen.getByRole('button', { name: 'Clear this turn' })).toBeTruthy();
  expect(bodies(f, '/stop')).toEqual([{}]);
  await click('Keep waiting');
  expect(bodies(f, '/stop')).toEqual([{}]);
  await click('Stop this turn');
  expect(screen.getByRole('button', { name: 'Clear this turn' })).toBeTruthy();
  f.stop(async () => {
    f.current.state = 'idle';
    return Response.json({ ok: true });
  });
  await click('Clear this turn');
  expect(screen.getByText('Turn cleared and marked stopped. You can send again.')).toBeTruthy();
  expect(bodies(f, '/stop')).toEqual([{}, {}, { confirm: true }]);
  expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false);
});

it.each([403, 500])('shows the refused Stop sentence (%s)', async (status) => {
  const f = await fixture();
  f.stop(async () => Response.json({ error: 'The turn cannot be stopped.' }, { status }));
  await click('Stop this turn');
  expect(screen.getByText('The turn cannot be stopped.')).toBeTruthy();
  expect(bodies(f, '/stop')).toEqual([{}]);
  expect(screen.queryByRole('button', { name: 'Clear this turn' })).toBeNull();
});

it('queues by Enter while Send waits, then dispatches once when the turn succeeds', async () => {
  const f = await fixture();
  const box = queue('Next request');
  expect(bodies(f, '/send')).toEqual([]);
  f.current.messages.push({ from: 'system', text: '', at, end: { seconds: 2 } });
  f.current.state = 'idle';
  await poll();
  expect(bodies(f, '/send')).toEqual([{ text: 'Next request' }]);
  expect(box).toHaveProperty('value', '');
  // Observe the stored send before ending that turn; the local echo is not an acknowledgement.
  await poll();
  expect(screen.queryByText('Sending')).toBeNull();
  expect(screen.getByRole('button', { name: 'Stop this turn' })).toBeTruthy();
  f.current.state = 'idle';
  await poll();
  expect(screen.queryByRole('button', { name: 'Stop this turn' })).toBeNull();
  expect(bodies(f, '/send')).toHaveLength(1);
});

it('returns the queued message to the box when the turn fails, without dispatching', async () => {
  const f = await fixture();
  const box = queue('Keep these words');
  f.current.state = 'failed';
  await poll();
  expect(box).toHaveProperty('value', 'Keep these words');
  expect(bodies(f, '/send')).toEqual([]);
  f.current.state = 'idle';
  await poll();
  expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false);
  expect(bodies(f, '/send')).toEqual([]);
});

it('cancels a queued dispatch on navigation and retains the draft on returning', async () => {
  const f = await fixture();
  queue('Keep this for later');
  await click(/^Brand/);
  expect(screen.getByRole('textbox', { name: 'About: Brand' })).toBeTruthy();
  f.current.state = 'idle';
  await poll();
  await click(/^Brief/);
  expect(screen.getByRole('textbox', { name: 'About: Brief' })).toHaveProperty(
    'value',
    'Keep this for later',
  );
  expect(bodies(f, '/send')).toEqual([]);
});

it('retries the last own message and shows the stored failure detail', async () => {
  const f = await fixture('failed');
  f.current.messages.push({
    from: 'system',
    text: 'The agent stopped.',
    detail: 'Stored stderr',
    at,
  });
  await poll();
  await click('Try again');
  expect(bodies(f, '/send')).toEqual([{ text: 'Make the brief' }]);
  expect(screen.getByText('Stored stderr')).toBeTruthy();
});

it('the permission skip sends only a request to continue, with no grants', async () => {
  const f = await fixture('idle');
  f.current.messages.push({
    from: 'system',
    text: '',
    at,
    detail: JSON.stringify(
      { permissions: { additionalDirectories: ['C:/products/reference'] } },
      null,
      2,
    ),
    permission: {
      path: 'C:/products/reference',
      setting: 'permissions.additionalDirectories',
      file: '.claude/settings.local.json',
    },
  });
  await poll();
  await click('Continue without it');
  expect(bodies(f, '/send')).toEqual([
    { text: 'Continue without that read. Use only the files you are already allowed to read.' },
  ]);
  expect(
    f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path),
  ).toEqual(['/api/chats/brief/send']);
});

const refusedCall = (target: string, verb: 'read' | 'ran' | 'edit' = 'ran') => ({
  from: 'system' as const,
  text: '',
  at,
  agent: 'claude' as const,
  tool: { verb, targets: [target], refused: true },
});
const posts = (f: Awaited<ReturnType<typeof fixture>>) =>
  f.fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path);

it('asking again sends one ordinary chat message naming the same call, and nothing else', async () => {
  const f = await fixture('idle');
  f.current.messages.push(refusedCall('pnpm ape prototype data --json'));
  await poll();
  await click('Ask the agent to try again');
  expect(bodies(f, '/send')).toEqual([
    {
      text: 'Please try this again, with the access you already have: Running pnpm ape prototype data --json. If it is refused again, say so; do not report it as done.',
    },
  ]);
  expect(posts(f)).toEqual(['/api/chats/brief/send']);
});

it('continuing sends one ordinary chat message saying the call was skipped, and nothing else', async () => {
  const f = await fixture('idle');
  f.current.messages.push(refusedCall('design/Welcome.tsx', 'edit'));
  await poll();
  await click('Continue without it');
  expect(bodies(f, '/send')).toEqual([
    {
      text: 'Continue without this: Editing design/Welcome.tsx. It was skipped, so do not report its result or changes.',
    },
  ]);
  expect(posts(f)).toEqual(['/api/chats/brief/send']);
});

it('labels Sending until the next controlled poll stores the message', async () => {
  const f = await fixture('idle');
  f.send(async () => Response.json({ ok: true }));
  fireEvent.change(screen.getByRole('textbox', { name: /^About:/ }), {
    target: { value: 'Store this' },
  });
  await click('Send');
  expect(screen.getByText('Sending')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
  f.current.messages.push({ from: 'you', text: 'Store this', at: new Date().toISOString() });
  await poll();
  expect(screen.queryByText('Sending')).toBeNull();
  expect(screen.getAllByText('Store this', { selector: 'p' })).toHaveLength(1);
});

it('shows the agent readiness facts before Send and blocks both click and Enter', async () => {
  const f = await fixture('idle');
  f.state.agents.found = [{ id: 'claude', state: 'signin' }];
  await poll();
  expect(screen.getByText("Claude Code isn't ready on this computer")).toBeTruthy();
  const box = screen.getByRole('textbox', { name: /^About:/ });
  fireEvent.change(box, { target: { value: 'Wait for setup' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await click('Send');
  expect(bodies(f, '/send')).toEqual([]);
  expect(box).toHaveProperty('value', 'Wait for setup');
});

it('retains the draft when the panel is closed and reopened', async () => {
  const f = await fixture('idle');
  fireEvent.change(screen.getByRole('textbox', { name: /^About:/ }), {
    target: { value: 'Keep my draft' },
  });
  await click('Agent panel');
  expect(screen.queryByRole('textbox', { name: 'About: Brief' })).toBeNull();
  await click('Agent panel');
  expect(screen.getByRole('textbox', { name: 'About: Brief' })).toHaveProperty(
    'value',
    'Keep my draft',
  );
  expect(bodies(f, '/send')).toEqual([]);
});

it('aborts Stop on unmount and ignores its late completion', async () => {
  const f = await fixture();
  let finish!: (response: Response) => void;
  let signal: AbortSignal | null | undefined;
  f.stop((_body, init) => {
    signal = init?.signal;
    return new Promise<Response>((resolve) => {
      finish = resolve;
    });
  });
  await click('Stop this turn');
  expect(finish).toBeTypeOf('function');
  f.ui.unmount();
  const before = f.fetch.mock.calls.length;
  expect(signal?.aborted).toBe(true);
  await act(async () => finish(Response.json({ ok: true, confirmation: 'Late confirmation' })));
  expect(f.fetch.mock.calls).toHaveLength(before);
  expect(screen.queryByText('Late confirmation')).toBeNull();
});

it.each(['failed-end', 'refused-before-launch', 'cleared'] as const)(
  'does not dispatch a queued message after %s in another tab',
  async (ending) => {
    const f = await fixture();
    const box = queue('Leave this unsent');
    if (ending === 'failed-end')
      f.current.messages.push({ from: 'system', text: '', at, end: { seconds: 3, failed: true } });
    else f.current.messages.push({ from: 'system', text: 'This turn stopped before launch.', at });
    f.current.state = ending === 'refused-before-launch' ? 'failed' : 'idle';
    await poll();
    expect(box).toHaveProperty('value', 'Leave this unsent');
    expect(bodies(f, '/send')).toEqual([]);
  },
);

it('retains a queued draft across a whole StudioApp remount without dispatching it', async () => {
  const f = await fixture();
  queue('Keep across remounts');
  f.ui.unmount();
  f.current.messages.push({ from: 'system', text: '', at, end: { seconds: 3 } });
  f.current.state = 'idle';
  await f.mount();
  expect(screen.getByRole('textbox', { name: 'About: Brief' })).toHaveProperty(
    'value',
    'Keep across remounts',
  );
  expect(screen.queryByText('Sends when this turn ends')).toBeNull();
  expect(bodies(f, '/send')).toEqual([]);
});

it.each([409, 500])(
  'keeps a rejected Stop sentence through successful idle polls until a send (%s)',
  async (status) => {
    const f = await fixture();
    f.stop(async () => Response.json({ error: 'Stop was refused.' }, { status }));
    await click('Stop this turn');
    expect(screen.getByText('Stop was refused.')).toBeTruthy();
    f.current.state = 'idle';
    await poll(3);
    expect(screen.getByText('Stop was refused.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: /^About:/ }), {
      target: { value: 'Continue now' },
    });
    await click('Send');
    expect(screen.queryByText('Stop was refused.')).toBeNull();
  },
);
