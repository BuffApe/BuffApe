import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SnapshotRead, SnapshotRequest } from './prototype-snapshot.ts';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const tick = async (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));

function returnToTab() {
  act(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
}

it('waits after an ordinary snapshot deadline and replaces the stalled read on return', async () => {
  const source = { change: 'C-001', checkout: 'test', commit: 'a'.repeat(40), dirty: false };
  const late = Promise.withResolvers<SnapshotRead>();
  const newSource = { ...source, commit: 'b'.repeat(40) };
  const snapshot = vi.fn(async (_request: SnapshotRequest, _signal?: AbortSignal) => {
    if (snapshot.mock.calls.length === 2) return late.promise;
    if (snapshot.mock.calls.length === 4) throw new Error('Snapshot read refused');
    return {
      status: 'idle' as const,
      source: snapshot.mock.calls.length === 1 ? source : newSource,
    };
  });
  const hook = renderHook(() => usePrototypeSnapshot({ snapshot }, 0, 'C-001', true, 1000));
  await tick();
  expect(hook.result.current.reply?.source).toEqual(source);
  await tick(60_000);
  expect(snapshot).toHaveBeenCalledTimes(2);
  expect(snapshot.mock.calls[1]?.[1]?.aborted).toBe(true);
  returnToTab();
  await tick();
  expect(snapshot).toHaveBeenCalledTimes(3);
  expect(hook.result.current.reply?.source).toEqual(newSource);
  await act(async () => late.resolve({ status: 'idle', source }));
  expect(hook.result.current.reply?.source).toEqual(newSource);
  await tick(1000);
  expect(snapshot).toHaveBeenCalledTimes(4);
  expect(hook.result.current.reply?.source).toEqual(newSource);
  await tick(2000);
  expect(snapshot).toHaveBeenCalledTimes(5);
  expect(hook.result.current.reply?.source).toEqual(newSource);
});

it('keeps snapshot writes ordered when a return replaces a read queued behind a write', async () => {
  const source = { change: 'C-001', checkout: 'test', commit: 'a'.repeat(40), dirty: false };
  const start = Promise.withResolvers<SnapshotRead>();
  const stop = Promise.withResolvers<SnapshotRead>();
  const snapshot = vi.fn(async ({ action }: SnapshotRequest) => {
    if (action === 'start') return start.promise;
    if (action === 'stop') return stop.promise;
    return { status: 'idle' as const, source };
  });
  const hook = renderHook(() => usePrototypeSnapshot({ snapshot }, 0, 'C-001', true, 1000));
  await tick();
  act(() => void hook.result.current.start());
  await tick(1000);
  act(() => void hook.result.current.stop());
  returnToTab();
  await tick();
  expect(snapshot.mock.calls.map(([req]) => req.action)).toEqual(['read', 'start']);
  await act(async () => start.resolve({ status: 'idle', source }));
  expect(snapshot.mock.calls.map(([req]) => req.action)).toEqual(['read', 'start', 'stop']);
  await act(async () => stop.resolve({ status: 'idle', source }));
  expect(snapshot.mock.calls.map(([req]) => req.action)).toEqual(['read', 'start', 'stop', 'read']);
});

it('settles a six-second recheck despite unchanged studio updates every five seconds', async () => {
  const source = { change: 'C-001', checkout: 'test', commit: 'a'.repeat(40), dirty: false };
  const snapshot = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 6000));
    return { status: 'passed' as const, source, recordable: true };
  });
  const hook = renderHook(({ poll }) => usePrototypeSnapshot({ snapshot }, poll, 'C-001'), {
    initialProps: { poll: { revision: 0 } },
  });
  await tick(6000);
  expect(hook.result.current.reply?.recordable).toBe(true);
  let answer: boolean | undefined;
  let ended: number | undefined;
  const started = Date.now();
  act(() => {
    void hook.result.current.check().then((result) => {
      answer = result;
      ended = Date.now();
    });
  });
  for (let update = 0; update < 4; update++) {
    await tick(5000);
    hook.rerender({ poll: { revision: 0 } });
  }
  expect(answer).toBe(true);
  expect(ended).toBe(started + 6000);
  hook.unmount();
  await tick(6000);
  expect(vi.getTimerCount()).toBe(0);
});

it('rejects proof changed during the follow-up, then reads the new facts once', async () => {
  let commit = 'a'.repeat(40);
  let active = 0;
  let peak = 0;
  const snapshot = vi.fn(async () => {
    active++;
    peak = Math.max(peak, active);
    const source = { change: 'C-001', checkout: 'test', commit, dirty: false };
    if (snapshot.mock.calls.length > 1) await new Promise((resolve) => setTimeout(resolve, 6000));
    active--;
    return { status: 'passed' as const, source, recordable: true };
  });
  const hook = renderHook(({ poll }) => usePrototypeSnapshot({ snapshot }, poll, 'C-001'), {
    initialProps: { poll: { revision: 0 } },
  });
  await tick();
  expect(hook.result.current.reply?.source.commit).toBe(commit);
  let answer: boolean | undefined;
  act(() => {
    void hook.result.current.check().then((result) => {
      answer = result;
    });
  });
  await tick(1000);
  hook.rerender({ poll: { revision: 1 } });
  await tick(5000);
  expect(snapshot).toHaveBeenCalledTimes(3);
  expect(active).toBe(1);
  // The follow-up captured the old proof; the checkout changes before it answers.
  commit = 'b'.repeat(40);
  await tick(1000);
  hook.rerender({ poll: { revision: 2 } });
  await tick(1000);
  hook.rerender({ poll: { revision: 2 } });
  await tick(4000);
  expect(answer).toBe(false);
  expect(hook.result.current.reply).toBeUndefined();
  await tick(1);
  expect(snapshot).toHaveBeenCalledTimes(4);
  expect(active).toBe(1);
  await tick(6000);
  expect(hook.result.current.reply?.source.commit).toBe(commit);
  expect(hook.result.current.reply?.recordable).toBe(true);
  let next: boolean | undefined;
  act(() => {
    void hook.result.current.check().then((result) => {
      next = result;
    });
  });
  await tick(6000);
  expect(next).toBe(true);
  expect(snapshot).toHaveBeenCalledTimes(5);
  expect(peak).toBe(1);
  hook.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
