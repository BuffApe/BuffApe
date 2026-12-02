import type { Chat } from '@buffcore/contracts/workbench';
import { act, render, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useChatRead, usePolling } from './chat-session.ts';
import { StudioApp } from './StudioApp.tsx';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

it('aborts a pending chat refresh on unmount and cannot restart it after cleanup', async () => {
  const signals: AbortSignal[] = [];
  const requests: (() => void)[] = [];
  const fetch = vi.fn((_path: unknown, init?: RequestInit) => {
    signals.push(init?.signal as AbortSignal);
    return new Promise<Response>((resolve) => requests.push(() => resolve(Response.json({}))));
  });
  const hook = renderHook(() =>
    useChatRead(
      { token: 'test', fetch: fetch as typeof globalThis.fetch, dark: false, onDark: () => {} },
      'brief',
    ),
  );
  const refresh = hook.result.current.refresh;
  await act(async () => {});
  const pending = refresh();
  try {
    expect(signals).toHaveLength(1);
    hook.unmount();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    await refresh();
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    hook.unmount();
    for (const resolve of requests) resolve();
    await pending;
  }
});

it('cleans up the polling timeout and every poll or manual refresh signal', async () => {
  vi.useFakeTimers();
  const read = vi.fn(async (_signal: AbortSignal) => {});
  const hook = renderHook(() => usePolling(read, 25));
  try {
    await act(async () => {});
    await hook.result.current();
    await act(async () => vi.advanceTimersByTimeAsync(25));
    expect(read).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(1);
    hook.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(read.mock.calls.every(([signal]) => signal.aborted)).toBe(true);
    await hook.result.current();
    expect(read).toHaveBeenCalledTimes(3);
  } finally {
    hook.unmount();
    vi.useRealTimers();
  }
});

it('unmounts a running served panel with no polling or Working clock left', async () => {
  vi.useFakeTimers();
  const state = loopFacts();
  const chat: Chat = {
    id: 'brief',
    title: 'brief',
    page: 'brief',
    work: 'planning',
    agent: 'claude',
    state: 'running',
    messages: [{ from: 'you', text: 'Write the brief', at: '2026-11-06T12:00:00.000Z' }],
  };
  state.chats = [chat];
  const signals: AbortSignal[] = [];
  const fetch = vi.fn(async (path: unknown, init?: RequestInit) => {
    signals.push(init?.signal as AbortSignal);
    return Response.json(path === '/api/studio' ? state : chat);
  });
  window.history.replaceState(null, '', '#/brief');
  const ui = render(
    <LoopLocale>
      <StudioApp
        token="test"
        fetch={fetch as typeof globalThis.fetch}
        dark={false}
        onDark={() => {}}
      />
    </LoopLocale>,
  );
  try {
    await act(async () => {});
    // The step's fresh look (its review before Save) adds one poll to the page's timers.
    expect(vi.getTimerCount()).toBe(5);
    ui.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    ui.unmount();
    vi.useRealTimers();
  }
});
