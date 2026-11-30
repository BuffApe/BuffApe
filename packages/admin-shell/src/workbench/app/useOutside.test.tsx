import {
  type OutsideReply,
  type OutsideState,
  type StudioState,
  workbenchApi,
} from '@buffcore/contracts/workbench';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useOutside } from './useOutside.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const tick = (ms = 0) => act(async () => vi.advanceTimersByTimeAsync(ms));
const outside: OutsideState = { issues: { source: 'Tracker' }, changes: { source: 'Review' } };
const reply: OutsideReply = {
  issues: { source: 'Tracker', state: 'ok', topics: [] },
  changes: { source: 'Review', state: 'ok', changes: [] },
};
const unknown = {
  issues: { source: 'Tracker', state: 'unknown' },
  changes: { source: 'Review', state: 'unknown' },
};
type Fetch = NonNullable<Parameters<typeof useOutside>[3]>;
type Selection = { page: string; sources?: OutsideState };

it('fetches on Work and Issues, and stays idle with no sources or on another page', async () => {
  const fetch = vi.fn<Fetch>(async () => Response.json(reply));
  const { result, rerender } = renderHook<OutsideReply | undefined, Selection>(
    ({ page, sources }) => useOutside({ outside: sources }, page, 'test-token', fetch),
    { initialProps: { page: 'work' } },
  );
  await tick(60_000);
  expect(result.current).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
  rerender({ page: 'brief', sources: outside });
  await tick(60_000);
  expect(fetch).not.toHaveBeenCalled();
  rerender({ page: 'work', sources: outside });
  await tick();
  expect(fetch).toHaveBeenCalledExactlyOnceWith(workbenchApi.outside, {
    headers: { [workbenchApi.tokenHeader]: 'test-token' },
    signal: expect.any(AbortSignal),
  });
  expect(result.current).toEqual(reply);
  rerender({ page: 'work', sources: structuredClone(outside) });
  await tick(29_999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  rerender({ page: 'issues', sources: outside });
  await tick();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(result.current).toEqual(reply);
  rerender({ page: 'brief', sources: outside });
  await tick(60_000);
  expect(result.current).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('reports failures as unknown, and keeps a successful registered source beside them', async () => {
  const fetch = vi
    .fn<Fetch>()
    .mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(new Response('', { status: 403 }))
    .mockResolvedValueOnce(Response.json({ issues: { ...reply.issues, extra: true } }))
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(Response.json({ issues: reply.issues }));
  const hook = renderHook(() => useOutside({ outside }, 'work', 'test-token', fetch));
  await tick();
  expect(hook.result.current).toEqual(reply);
  for (let attempt = 0; attempt < 3; attempt++) {
    await tick(30_000);
    expect(hook.result.current).toEqual(unknown);
  }
  await tick(30_000);
  expect(hook.result.current).toEqual({ ...unknown, issues: reply.issues });
});

it('discards late results after a session change and aborts an in-flight read on unmount', async () => {
  const previous = Promise.withResolvers<Response>();
  const current = Promise.withResolvers<Response>();
  const afterUnmount = Promise.withResolvers<Response>();
  const fetch = vi
    .fn<Fetch>()
    .mockReturnValueOnce(previous.promise)
    .mockReturnValueOnce(current.promise)
    .mockReturnValueOnce(afterUnmount.promise);
  const { result, rerender, unmount } = renderHook(
    ({ token }) => useOutside({ outside: { changes: outside.changes } }, 'work', token, fetch),
    { initialProps: { token: 'older-token' } },
  );
  await tick(30_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  rerender({ token: 'current-token' });
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => previous.resolve(Response.json(reply)));
  expect(result.current).toBeUndefined();
  await act(async () => current.resolve(Response.json(reply)));
  expect(result.current).toEqual({ changes: reply.changes });
  await tick(30_000);
  const signal = fetch.mock.calls[2]?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => afterUnmount.reject(new Error('Aborted')));
  await tick(60_000);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('clears the previous viewer’s data and keeps only the source registered in state', async () => {
  const pending = Promise.withResolvers<Response>();
  const fetch = vi
    .fn<Fetch>()
    .mockResolvedValueOnce(Response.json(reply))
    .mockReturnValueOnce(pending.promise);
  const { result, rerender } = renderHook<
    OutsideReply | undefined,
    { state: Pick<StudioState, 'outside' | 'viewer'> | null }
  >(({ state }) => useOutside(state, 'issues', 'test-token', fetch), {
    initialProps: { state: null },
  });
  const state = { outside: { issues: outside.issues } };
  rerender({ state });
  await tick();
  expect(result.current).toEqual({ issues: reply.issues });
  rerender({ state: { ...state, viewer: { name: 'New viewer', role: 'reader', rights: [] } } });
  expect(result.current).toBeUndefined();
  await act(async () =>
    pending.resolve(Response.json({ issues: { ...reply.issues, source: 'Other source' } })),
  );
  expect(result.current).toEqual({ issues: unknown.issues });
});

it('ends a read that never settles as unknown after 35 s, aborts it, and polls again', async () => {
  const fetch = vi
    .fn<Fetch>()
    .mockReturnValueOnce(new Promise<Response>(() => {}))
    .mockResolvedValueOnce(Response.json(reply));
  const { result } = renderHook(() => useOutside({ outside }, 'work', 'test-token', fetch));
  await tick(34_999);
  expect(result.current).toBeUndefined();
  await tick(1);
  expect(result.current).toEqual(unknown);
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  await tick(30_000);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(result.current).toEqual(reply);
});
