import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SnapshotReply } from './prototype-snapshot.ts';
import {
  type ApproveFacts,
  approveStep,
  usePrototypeApproveAll,
} from './usePrototypeApproveAll.ts';

const reply = (over: Partial<SnapshotReply> = {}, source = {}): SnapshotReply => ({
  status: 'idle',
  source: { change: 'C-001', checkout: '/app', commit: 'c1', dirty: false, ...source },
  ...over,
});
const version = (n: number, commit: string) => ({
  version: n,
  commit,
  report: 'r',
  data: 'd',
  design: 'g',
  why: 'w',
  at: '2026-12-16T10:00:00.000Z',
});
const facts = (over: Partial<ApproveFacts> = {}): ApproveFacts => ({
  busy: false,
  reply: reply(),
  versions: [],
  approved: [],
  ...over,
});
const none = new Set<string>();

describe('one press of Approve: the next step', () => {
  it('saves, checks, records and approves, in that order, from what is true now', () => {
    expect(approveStep(facts({ reply: reply({}, { dirty: true }) }), none)).toEqual({
      do: 'save',
      key: 'save:c1',
    });
    expect(approveStep(facts(), none)).toEqual({ do: 'check', key: 'check:c1' });
    expect(
      approveStep(facts({ reply: reply({ status: 'passed', recordable: true }) }), none),
    ).toEqual({ do: 'record', key: 'record:c1' });
    const recorded = facts({ versions: [version(1, 'c0'), version(2, 'c1')] });
    expect(approveStep(recorded, none)).toEqual({ do: 'approve', key: 'approve:2', version: 2 });
    expect(approveStep({ ...recorded, approved: [2] }, none)).toEqual({ done: true });
  });

  it('waits while anything runs, and stops on failed checks, no servers or a linked checkout', () => {
    expect(approveStep(facts({ busy: true }), none)).toEqual({ wait: true });
    expect(approveStep(facts({ reply: undefined }), none)).toEqual({ wait: true });
    expect(approveStep(facts({ reply: reply({ status: 'running' }) }), none)).toEqual({
      wait: true,
    });
    expect(approveStep(facts({ reply: reply({ status: 'failed' }) }), none)).toEqual({
      stop: 'failed',
    });
    expect(approveStep(facts({ reply: reply({ status: 'serversNeeded' }) }), none)).toEqual({
      stop: 'servers',
    });
    expect(approveStep(facts({ reply: reply({ linked: true }) }), none)).toEqual({
      stop: 'linked',
    });
  });

  it('never repeats a step that left things as they were: a save gets two goes, the rest one', () => {
    const dirty = facts({ reply: reply({}, { dirty: true }) });
    expect(approveStep(dirty, new Set(['save:c1']))).toEqual({ do: 'save', key: 'save:c1:again' });
    expect(approveStep(dirty, new Set(['save:c1', 'save:c1:again']))).toEqual({ stop: 'save' });
    expect(approveStep(facts(), new Set(['check:c1']))).toEqual({ stop: 'check' });
    const ready = facts({ reply: reply({ status: 'passed', recordable: true }) });
    expect(approveStep(ready, new Set(['record:c1']))).toEqual({
      do: 'record',
      key: 'record:c1:again',
    });
    expect(approveStep(ready, new Set(['record:c1', 'record:c1:again']))).toEqual({
      stop: 'record',
    });
    const recorded = facts({ versions: [version(1, 'c1')] });
    expect(approveStep(recorded, new Set(['approve:1']))).toEqual({ done: true });
  });

  it('a passing check whose screens are not saved yet records (saving them), never checks again', () => {
    const passed = facts({ reply: reply({ status: 'passed', recordable: false }) });
    expect(approveStep(passed, new Set(['check:c1']))).toEqual({ do: 'record', key: 'record:c1' });
  });

  it('approves the version its snapshot proved after the version file is saved, never records again', () => {
    const proof = { change: 'C-001', checkout: '/app', commit: 'c1' };
    const saved = facts({
      reply: reply({ status: 'passed', recordable: false, proof }, { commit: 'c2' }),
      versions: [version(1, 'c1')],
    });
    expect(approveStep(saved, new Set(['record:c1']))).toEqual({
      do: 'approve',
      key: 'approve:1',
      version: 1,
    });
  });

  it('a new commit after a save starts its own steps', () => {
    const saved = facts({ reply: reply({}, { commit: 'c2' }) });
    expect(approveStep(saved, new Set(['save:c1']))).toEqual({ do: 'check', key: 'check:c2' });
  });
});

describe('usePrototypeApproveAll', () => {
  afterEach(() => vi.useRealTimers());
  const doors = () => ({
    save: vi.fn(async () => {}),
    check: vi.fn(),
    record: vi.fn(async () => {}),
    approve: vi.fn(async () => {}),
  });

  it('does nothing until pressed, then each step once, as the facts move', async () => {
    const d = doors();
    const { result, rerender } = renderHook(({ f }) => usePrototypeApproveAll(f, d, 'C-001'), {
      initialProps: { f: facts({ reply: reply({}, { dirty: true }) }) },
    });
    expect(d.save).not.toHaveBeenCalled();
    await act(async () => result.current.start());
    expect(d.save).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ running: true, stage: 'save' });
    // The save made commit c2; the checks pass; the version is recorded; it is approved.
    await act(async () => rerender({ f: facts({ reply: reply({}, { commit: 'c2' }) }) }));
    expect(d.check).toHaveBeenCalledTimes(1);
    await act(async () =>
      rerender({
        f: facts({ reply: reply({ status: 'passed', recordable: true }, { commit: 'c2' }) }),
      }),
    );
    expect(d.record).toHaveBeenCalledTimes(1);
    const recorded = facts({
      reply: reply({ status: 'passed', recordable: true }, { commit: 'c2' }),
      versions: [version(3, 'c2')],
    });
    await act(async () => rerender({ f: recorded }));
    expect(d.approve).toHaveBeenCalledWith(3);
    // The approval's own answer ends the press.
    expect(result.current).toMatchObject({ running: false, stop: undefined });
    expect(d.save).toHaveBeenCalledTimes(1);
  });

  it('waits for a step to settle, then stops with a reason when nothing moved', async () => {
    vi.useFakeTimers();
    const d = doors();
    const f = facts({ reply: reply({ status: 'passed', recordable: true }) });
    const { result, rerender } = renderHook(({ f }) => usePrototypeApproveAll(f, d, 'C-001'), {
      initialProps: { f },
    });
    await act(async () => result.current.start());
    expect(d.record).toHaveBeenCalledTimes(1);
    await act(async () => rerender({ f: { ...f } }));
    expect(result.current.running).toBe(true);
    // Nothing moved: a second go (the first may only have listed the files), then a stop.
    await act(async () => vi.advanceTimersByTimeAsync(21_000));
    await act(async () => rerender({ f: { ...f } }));
    expect(d.record).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(21_000));
    await act(async () => rerender({ f: { ...f } }));
    expect(d.record).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ running: false, stop: 'record' });
    // Pressing again tries again.
    await act(async () => result.current.start());
    expect(d.record).toHaveBeenCalledTimes(3);
  });
});
