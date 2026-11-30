import type { Chat } from '@buffcore/contracts/workbench';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useChatRead, usePolling } from './chat-session.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const tick = async (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));

function slowFetch() {
  let active = 0;
  let maximum = 0;
  const finish: (() => void)[] = [];
  const signals: AbortSignal[] = [];
  const fetch = vi.fn((_path: unknown, init?: RequestInit) => {
    active++;
    maximum = Math.max(active, maximum);
    const signal = init?.signal as AbortSignal;
    signals.push(signal);
    return new Promise<Response>((resolve, reject) => {
      const abort = () => {
        active--;
        reject(new Error('Aborted'));
      };
      signal.addEventListener('abort', abort, { once: true });
      finish.push(() => {
        signal.removeEventListener('abort', abort);
        active--;
        resolve(Response.json({}));
      });
    });
  });
  return { fetch, finish, signals, maximum: () => maximum };
}

it('waits for slow fetches and shares manual refreshes without overlapping an endpoint', async () => {
  const server = slowFetch();
  const read = (signal: AbortSignal) => server.fetch('/api/studio', { signal }).then(() => {});
  const hook = renderHook(() => usePolling(read, 1000));
  await tick();
  const first = hook.result.current();
  const second = hook.result.current();
  await tick(4000);
  expect(server.fetch).toHaveBeenCalledTimes(1);
  await act(async () => server.finish[0]?.());
  expect(server.fetch).toHaveBeenCalledTimes(2);
  await tick(4000);
  expect(server.maximum()).toBe(1);
  await act(async () => server.finish[1]?.());
  await Promise.all([first, second]);
  await tick(999);
  expect(server.fetch).toHaveBeenCalledTimes(2);
  await tick(1);
  expect(server.fetch).toHaveBeenCalledTimes(3);
  hook.unmount();
  expect(server.signals.at(-1)?.aborted).toBe(true);
  await tick(60_000);
  expect(server.fetch).toHaveBeenCalledTimes(3);
});

it('doubles failures up to 30 seconds and resets the interval after success', async () => {
  let ok = false;
  const fetch = vi.fn(async () => Response.json({}, { status: ok ? 200 : 503 }));
  const failure = vi.fn();
  const read = async (_signal: AbortSignal) => {
    if (!(await fetch()).ok) throw new Error('Offline');
  };
  const hook = renderHook(() => usePolling(read, 1000, failure));
  await tick();
  for (const delay of [2000, 4000, 8000, 16_000, 30_000, 30_000]) {
    const count = fetch.mock.calls.length;
    await tick(delay - 1);
    expect(fetch).toHaveBeenCalledTimes(count);
    await tick(1);
    expect(fetch).toHaveBeenCalledTimes(count + 1);
  }
  expect(failure).toHaveBeenCalledTimes(7);
  ok = true;
  await tick(30_000);
  const count = fetch.mock.calls.length;
  await tick(999);
  expect(fetch).toHaveBeenCalledTimes(count);
  await tick(1);
  expect(fetch).toHaveBeenCalledTimes(count + 1);
  hook.unmount();
});

it('pauses in a hidden tab, resumes immediately and does not overlap a pending read', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  const server = slowFetch();
  const read = (signal: AbortSignal) => server.fetch('/api/chats/one', { signal }).then(() => {});
  const hook = renderHook(() => usePolling(read, 1000));
  await tick(20_000);
  void hook.result.current();
  await tick();
  expect(server.fetch).not.toHaveBeenCalled();
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(server.fetch).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('hidden');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await act(async () => server.finish[0]?.());
  await tick(20_000);
  expect(server.fetch).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(server.fetch).toHaveBeenCalledTimes(2);
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(server.maximum()).toBe(1);
  hook.unmount();
});

it('aborts a request at 10 seconds, reports failure, then backs off', async () => {
  const server = slowFetch();
  const read = (signal: AbortSignal) =>
    server.fetch('/api/prototype/snapshot', { signal }).then(() => {});
  const failure = vi.fn();
  const hook = renderHook(() => usePolling(read, 1000, failure));
  await tick(9999);
  expect(server.signals[0]?.aborted).toBe(false);
  await tick(1);
  expect(server.signals[0]?.aborted).toBe(true);
  expect(failure).toHaveBeenCalledTimes(1);
  await tick(1999);
  expect(server.fetch).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(server.fetch).toHaveBeenCalledTimes(2);
  expect(server.maximum()).toBe(1);
  hook.unmount();
});

it('aborts on endpoint replacement and ignores an old answer delivered after the new answer', async () => {
  const held: Array<{ path: string; signal: AbortSignal; finish: (answer: Response) => void }> = [];
  const fetch = (path: unknown, init?: RequestInit) =>
    new Promise<Response>((finish) => {
      held.push({ path: String(path), signal: init?.signal as AbortSignal, finish });
    });
  const chat = (id: string): Chat => ({
    id,
    page: 'brief',
    title: 'brief',
    work: 'loop',
    agent: 'claude',
    state: 'idle',
    messages: [],
  });
  const hook = renderHook(
    ({ id, revision }) =>
      useChatRead(
        {
          token: 'test',
          dark: false,
          onDark() {},
          fetch: (path, init) => {
            void revision;
            return fetch(path, init);
          },
        },
        id,
      ),
    {
      initialProps: { id: 'one', revision: 0 },
    },
  );
  hook.rerender({ id: 'one', revision: 1 });
  hook.rerender({ id: 'two', revision: 2 });
  await act(async () => {
    for (const request of held.filter((request) => request.path === '/api/chats/two'))
      request.finish(Response.json(chat('two')));
  });
  await act(async () => {
    for (const request of held.filter((request) => request.path === '/api/chats/one'))
      request.finish(Response.json(chat('one')));
  });
  expect(hook.result.current.chat).toEqual(chat('two'));
  expect(hook.result.current.trouble).toBe(false);
  expect(held.map((request) => request.path)).toEqual(['/api/chats/one', '/api/chats/two']);
  expect(held[0]?.signal.aborted).toBe(true);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('uses the latest callback without extra reads or timers when its identity changes', async () => {
  const reads = vi.fn();
  const hook = renderHook(
    ({ version }) =>
      usePolling(async () => {
        reads(version);
      }, 1000),
    {
      initialProps: { version: 0 },
    },
  );
  await tick();
  for (let version = 1; version <= 3; version++) {
    hook.rerender({ version });
    await tick();
  }
  expect(reads.mock.calls).toEqual([[0]]);
  expect(vi.getTimerCount()).toBe(1);
  await tick(1000);
  expect(reads.mock.calls).toEqual([[0], [3]]);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('waits for a timed-out read to settle before starting the next scheduled read', async () => {
  const failure = vi.fn();
  const signals: AbortSignal[] = [];
  const late = Promise.withResolvers<string>();
  const read = vi.fn((signal: AbortSignal) => {
    signals.push(signal);
    return signals.length === 1 ? late.promise : Promise.resolve('fresh');
  });
  const hook = renderHook(() => usePolling(read, 1000, failure));
  await tick(60_000);
  expect(signals[0]?.aborted).toBe(true);
  expect(failure).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => late.reject(new Error('Late fetch error')));
  expect(failure).toHaveBeenCalledTimes(1);
  await tick(1999);
  expect(read).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(read).toHaveBeenCalledTimes(2);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('replaces the read on every return, even when earlier cancelled reads never settle', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const first = Promise.withResolvers<string>();
  const second = Promise.withResolvers<string>();
  const third = Promise.withResolvers<string>();
  const periodic = Promise.withResolvers<string>();
  const read = vi.fn(async (_signal: AbortSignal) => 'fresh');
  read
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
    .mockReturnValueOnce(third.promise)
    .mockReturnValueOnce(periodic.promise);
  const onReturn = vi.fn();
  const hook = renderHook(() => usePolling(read, 1000, undefined, undefined, undefined, onReturn));
  const focus = () => act(() => window.dispatchEvent(new Event('focus')));
  const blur = () => act(() => window.dispatchEvent(new Event('blur')));
  focus();
  await tick();
  expect(onReturn).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  const answer = hook.result.current();
  blur();
  focus();
  await tick();
  expect(read.mock.calls[0]?.[0].aborted).toBe(true);
  expect(read).toHaveBeenCalledTimes(2);
  focus();
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  await tick();
  expect(read.mock.calls[1]?.[0].aborted).toBe(false);
  expect(onReturn).toHaveBeenCalledTimes(1);
  blur();
  focus();
  await tick();
  expect(read.mock.calls[1]?.[0].aborted).toBe(true);
  expect(onReturn).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(3);
  focus();
  focus();
  await tick();
  expect(onReturn).toHaveBeenCalledTimes(2);
  await act(async () => third.resolve('fresh'));
  expect(await answer).toBe('fresh');
  await tick(1000);
  expect(read).toHaveBeenCalledTimes(4);
  focus();
  focus();
  await tick();
  expect(read.mock.calls[3]?.[0].aborted).toBe(false);
  expect(onReturn).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(4);
  hook.unmount();
  await act(async () => periodic.resolve('finished'));
  expect(vi.getTimerCount()).toBe(0);
});

it('coalesces refreshes during the follow-up and settles after at most two reads', async () => {
  const held: (() => void)[] = [];
  const read = vi.fn(() => new Promise<void>((resolve) => held.push(resolve)));
  const hook = renderHook(() => usePolling(read, 5000));
  const first = hook.result.current();
  const second = hook.result.current();
  await act(async () => held[0]?.());
  expect(read).toHaveBeenCalledTimes(2);
  let settled = false;
  const third = hook.result.current().then(() => {
    settled = true;
  });
  await act(async () => held[1]?.());
  expect(settled).toBe(true);
  expect(read).toHaveBeenCalledTimes(2);
  await Promise.all([first, second, third]);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('reads a chat every five seconds idle and every second during a turn', async () => {
  const chat: Chat = {
    id: 'one',
    page: 'brief',
    title: 'brief',
    agent: 'claude',
    work: 'loop',
    state: 'idle',
    messages: [],
  };
  const fetch = vi.fn(async () => Response.json(chat));
  const hook = renderHook(() =>
    useChatRead({ token: 'test', fetch, dark: false, onDark() {} }, 'one'),
  );
  await tick();
  await tick(4999);
  expect(fetch).toHaveBeenCalledTimes(1);
  chat.state = 'running';
  await tick(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  await tick(999);
  expect(fetch).toHaveBeenCalledTimes(2);
  await tick(1);
  expect(fetch).toHaveBeenCalledTimes(3);
  hook.unmount();
});
