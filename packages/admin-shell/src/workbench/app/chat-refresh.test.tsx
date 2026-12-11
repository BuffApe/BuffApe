import type { Chat } from '@buffcore/contracts/workbench';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { studioActions } from './actions.ts';
import { useChat } from './chat.ts';
import { studioPost } from './studio-post.ts';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const tick = async (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));

it.each([
  ['send', false],
  ['sendTo', false],
  ['send', true],
  ['sendTo', true],
] as const)(
  '%s refreshes the chat within one second and serializes a pending read (%s)',
  async (door, pending) => {
    const current: Chat = {
      id: 'brief',
      page: 'brief',
      title: 'brief',
      work: 'loop',
      agent: 'claude',
      state: 'idle',
      messages: [],
    };
    const state = loopFacts();
    state.chats = [current];
    let hold = false;
    let finish: (() => void) | undefined;
    let active = 0;
    let peak = 0;
    const fetch = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      if (hold)
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      active--;
      return Response.json(current);
    });
    const post = vi.fn(async () => {
      current.state = 'running';
      return { ok: true };
    });
    const actions = studioActions(post);
    const hook = renderHook(
      () => useChat({ token: 'test', fetch, dark: false, onDark() {} }, state, 'brief', actions),
      { wrapper: LoopLocale },
    );
    await tick();
    if (pending) {
      hold = true;
      await tick(5000);
      expect(active).toBe(1);
    }
    const before = fetch.mock.calls.length;
    await act(async () => {
      if (door === 'send') await hook.result.current.send('hello');
      else await hook.result.current.sendTo({ page: 'brief', work: 'loop' }, 'hello');
    });
    if (pending) {
      await tick(999);
      expect(fetch).toHaveBeenCalledTimes(before);
      hold = false;
      await act(async () => finish?.());
    }
    await tick();
    expect(fetch).toHaveBeenCalledTimes(before + 1);
    expect(post).toHaveBeenCalledWith('/api/chats/brief/send', { text: 'hello' }, undefined, false);
    expect(hook.result.current.chat.state).toBe('running');
    expect(peak).toBe(1);
    hook.unmount();
    expect(vi.getTimerCount()).toBe(0);
  },
);

it('refreshes the sent chat without waiting for a slow studio-facts refresh', async () => {
  const current: Chat = {
    id: 'brief',
    page: 'brief',
    title: 'brief',
    work: 'loop',
    agent: 'claude',
    state: 'idle',
    messages: [],
  };
  const state = loopFacts();
  state.chats = [current];
  const fetch = vi.fn(async (path: string) => {
    if (path.endsWith('/send')) {
      current.state = 'running';
      return Response.json({ ok: true });
    }
    return Response.json(current);
  });
  let release: (() => void) | undefined;
  const studioRead = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const actions = studioActions(
    studioPost(
      fetch as typeof globalThis.fetch,
      {},
      studioRead,
      () => {},
      () => {},
      'offline',
      'no answer yet',
    ),
  );
  const hook = renderHook(
    () =>
      useChat(
        { token: 'test', fetch: fetch as typeof globalThis.fetch, dark: false, onDark() {} },
        state,
        'brief',
        actions,
      ),
    { wrapper: LoopLocale },
  );
  await tick();
  let sent: boolean | undefined;
  act(() => {
    void hook.result.current.send('hello').then((result) => {
      sent = result;
    });
  });
  await tick(999);
  expect(fetch.mock.calls.filter(([path]) => path === '/api/chats/brief')).toHaveLength(2);
  expect(hook.result.current.chat.state).toBe('running');
  expect(studioRead).toHaveBeenCalledOnce();
  expect(sent).toBe(true);
  await act(async () => release?.());
  hook.unmount();
});

it('marks a taken finding’s send `fresh`, and only that send (SFX)', async () => {
  const current: Chat = {
    id: 'brief',
    page: 'brief',
    title: 'brief',
    work: 'loop',
    agent: 'claude',
    state: 'idle',
    messages: [],
  };
  const state = loopFacts();
  state.chats = [current];
  const fetch = vi.fn(async () => Response.json(current));
  const post = vi.fn(async () => ({ ok: true }));
  const hook = renderHook(
    () =>
      useChat(
        { token: 'test', fetch, dark: false, onDark() {} },
        state,
        'brief',
        studioActions(post),
      ),
    { wrapper: LoopLocale },
  );
  await tick();
  await act(async () => {
    await hook.result.current.sendTo({ page: 'brief', work: 'loop' }, 'Take it', true);
    await hook.result.current.sendTo({ page: 'brief', work: 'loop' }, 'Then this');
  });
  expect(post).toHaveBeenCalledWith(
    '/api/chats/brief/send',
    { text: 'Take it', fresh: true },
    undefined,
    false,
  );
  expect(post).toHaveBeenCalledWith(
    '/api/chats/brief/send',
    { text: 'Then this' },
    undefined,
    false,
  );
  hook.unmount();
});
