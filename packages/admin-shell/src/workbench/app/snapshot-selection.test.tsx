import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StudioActions } from './actions.ts';
import { type SnapshotReply, type SnapshotRequest, snapshotMatches } from './prototype-snapshot.ts';
import { usePrototypeSnapshot } from './usePrototypeSnapshot.ts';

it('withdraws the old change proof immediately and ignores its late reads after selection changes', async () => {
  const source = { change: 'C-001', checkout: 'tree/one', commit: 'a'.repeat(40), dirty: false };
  const old = { status: 'passed' as const, source, proof: source, recordable: true };
  let finish: (reply: typeof old) => void = () => {};
  const snapshot = vi.fn().mockResolvedValue(old);
  const actions = { snapshot } as unknown as StudioActions;
  const { result, rerender } = renderHook(
    ({ change }) => usePrototypeSnapshot(actions, change, change),
    { initialProps: { change: 'C-001' } },
  );
  await waitFor(() => expect(snapshotMatches(result.current.reply)).toBe(true));
  snapshot.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  rerender({ change: 'C-002' });
  expect(snapshotMatches(result.current.reply)).toBe(false);
  await act(async () => finish(old));
  expect(snapshotMatches(result.current.reply)).toBe(false);
  expect(snapshot).toHaveBeenLastCalledWith(
    { action: 'read', change: 'C-002' },
    expect.any(AbortSignal),
  );
});

it('keeps a new change pending when the previous change start resolves late', async () => {
  const pending = new Map<string, (reply: SnapshotReply) => void>();
  const source = (change: string) => ({
    change,
    checkout: `tree/${change}`,
    commit: 'a'.repeat(40),
    dirty: false,
  });
  const snapshot = vi.fn(
    (request: SnapshotRequest): Promise<SnapshotReply> =>
      request.action === 'start'
        ? new Promise((resolve) => {
            pending.set(request.change, resolve);
          })
        : Promise.resolve({ status: 'idle', source: source(request.change) }),
  );
  const actions = { snapshot } as unknown as StudioActions;
  const { result, rerender } = renderHook(
    ({ change }) => usePrototypeSnapshot(actions, change, change),
    { initialProps: { change: 'C-001' } },
  );
  await waitFor(() => expect(result.current.reply?.source.change).toBe('C-001'));
  act(() => {
    void result.current.start();
  });
  expect(result.current.pending).toBe(true);
  rerender({ change: 'C-002' });
  expect(result.current.pending).toBe(false);
  await waitFor(() => expect(result.current.reply?.source.change).toBe('C-002'));
  act(() => {
    void result.current.start();
  });
  await act(async () => pending.get('C-001')?.({ status: 'running', source: source('C-001') }));
  expect(result.current.pending).toBe(true);
  expect(result.current.reply?.source.change).toBe('C-002');
  await act(async () => pending.get('C-002')?.({ status: 'running', source: source('C-002') }));
  expect(result.current.pending).toBe(false);
  expect(result.current.reply?.status).toBe('running');
});

describe('check waits for the newest read', () => {
  const source = { change: 'C-001', checkout: 'tree/one', commit: 'a'.repeat(40), dirty: false };
  const passed: SnapshotReply = { status: 'passed', source, proof: source, recordable: true };
  const dirty: SnapshotReply = { status: 'idle', source: { ...source, dirty: true } };
  /** Mount reads answer at once; later reads wait for their own release. */
  function mount() {
    const held: Array<(reply: SnapshotReply) => void> = [];
    const snapshot = vi.fn(
      (): Promise<SnapshotReply> =>
        snapshot.mock.calls.length === 1
          ? Promise.resolve(passed)
          : new Promise((resolve) => held.push(resolve)),
    );
    const actions = { snapshot } as unknown as StudioActions;
    const hook = renderHook(({ poll }) => usePrototypeSnapshot(actions, poll, 'C-001'), {
      initialProps: { poll: 0 },
    });
    return { held, hook };
  }
  it('answers from a fresh poll queued while the recheck was in flight', async () => {
    const { held, hook } = mount();
    await waitFor(() => expect(snapshotMatches(hook.result.current.reply)).toBe(true));
    let answer: Promise<boolean> = Promise.resolve(false);
    act(() => {
      answer = hook.result.current.check();
    });
    await waitFor(() => expect(held).toHaveLength(1));
    hook.rerender({ poll: 1 });
    expect(held).toHaveLength(1);
    await act(async () => held[0]?.(passed));
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]?.(passed));
    expect(await answer).toBe(true);
  });
  it('still blocks when the queued fresh read is invalid', async () => {
    const { held, hook } = mount();
    await waitFor(() => expect(snapshotMatches(hook.result.current.reply)).toBe(true));
    let answer: Promise<boolean> = Promise.resolve(false);
    act(() => {
      answer = hook.result.current.check();
    });
    await waitFor(() => expect(held).toHaveLength(1));
    hook.rerender({ poll: 1 });
    expect(held).toHaveLength(1);
    await act(async () => held[0]?.(passed));
    await waitFor(() => expect(held).toHaveLength(2));
    await act(async () => held[1]?.(dirty));
    expect(await answer).toBe(false);
    expect(snapshotMatches(hook.result.current.reply)).toBe(false);
  });
});
