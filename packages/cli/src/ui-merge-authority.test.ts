import assert from 'node:assert/strict';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { turnPerson } from './commands/ui/chat/person.ts';
import {
  callMerge,
  type HostMerge,
  type MergeFacts,
  mergeContext,
  mergeMessage,
  mergeTimeout,
} from './commands/ui/merge-authority.ts';

const head = 'a'.repeat(40);
const facts: MergeFacts = {
  change: 'C-001',
  head,
  base: 'b'.repeat(40),
  candidate: 'c'.repeat(40),
  checks: [{ head, results: [{ command: 'node test', ok: true, exitCode: 0 }] }],
};
const identity = { viewer: { name: 'Sender', role: 'owner', rights: 'all' as const } };
const context = (merge: HostMerge, mergeTimeoutMs?: number) => {
  const found = mergeContext({ merge, identity, hosted: true, mergeTimeoutMs });
  assert(found);
  return found;
};

afterEach(() => vi.useRealTimers());
describe('host merge boundary', () => {
  it.each([
    'merge_authority_error',
    'merge_authority_timeout',
    'merge_authority_invalid',
    'merge_artifact_changed',
    'merge_not_observed',
    'merge_record_failed',
    'merge_publication_lock',
    'autopilot_merge_held',
  ])('rejects the reserved host refusal code %s', async (code) => {
    expect(
      await callMerge(
        context(async () => ({ status: 'not_merged', code })),
        facts,
        'person',
      ),
    ).toEqual({ status: 'not_merged', code: 'merge_authority_invalid' });
  });
  it.each(['constructor', 'toString', '__proto__'])(
    'preserves the stable refusal code %s as plain data',
    (code) => {
      expect(mergeMessage(code)).toContain(code);
    },
  );
  it('requires hosted identity and a build right; engine configuration grants neither', () => {
    const merge: HostMerge = async () => ({ status: 'pending' });
    expect(() => mergeContext({ merge })).toThrow();
    expect(() => mergeContext({ merge, identity, hosted: false })).toThrow();
    expect(() =>
      mergeContext({
        merge,
        hosted: true,
        identity: { viewer: { ...identity.viewer, rights: [] } },
      }),
    ).toThrow();
    expect(mergeContext({})).toBeUndefined();
  });
  it('checks the default and configured integer bounds', () => {
    expect(mergeTimeout()).toBe(5000);
    expect(mergeTimeout(1)).toBe(1);
    expect(mergeTimeout(30000)).toBe(30000);
    for (const bound of [0, -1, 1.5, 30001, NaN, Infinity])
      expect(() => mergeTimeout(bound)).toThrow();
  });
  it('takes one immutable snapshot and aborts its signal after settlement', async () => {
    const host = vi.fn<HostMerge>(async (input) => {
      expect(Object.isFrozen(input)).toBe(true);
      expect(Object.isFrozen(input.viewer)).toBe(true);
      expect(Object.isFrozen(input.checks[0]?.results[0])).toBe(true);
      return { status: 'merged', head, receipt: '<script>receipt</script>' };
    });
    const result = await callMerge(context(host), facts, 'person');
    expect(result).toEqual({ status: 'merged', head, receipt: '<script>receipt</script>' });
    expect(host).toHaveBeenCalledOnce();
    expect(host.mock.calls[0]?.[0].signal.aborted).toBe(true);
  });
  it.each([
    { status: 'merged', head: 'd'.repeat(40), receipt: 'wrong head' },
    { status: 'merged', head, receipt: '' },
    { status: 'merged', head, receipt: 'x'.repeat(2049) },
    { status: 'merged', head, receipt: 'control\u0000' },
    { status: 'pending', extra: true },
    { status: 'not_merged', code: 'bad code' },
    { status: 'unknown' },
  ])('refuses malformed answers: %j', async (answer) => {
    expect(
      await callMerge(
        context(async () => answer as never),
        facts,
        'person',
      ),
    ).toEqual({
      status: 'not_merged',
      code: 'merge_authority_invalid',
    });
  });
  it('preserves stable host refusals and pending', async () => {
    expect(
      await callMerge(
        context(async () => ({ status: 'not_merged', code: 'queue.stale' })),
        facts,
        'person',
      ),
    ).toEqual({ status: 'not_merged', code: 'queue.stale' });
    expect(
      await callMerge(
        context(async () => ({ status: 'pending' })),
        facts,
        'person',
      ),
    ).toEqual({
      status: 'pending',
    });
  });
  it.each(['throw', 'reject'])('contains a host %s', async (failure) => {
    const merge = vi.fn(() => {
      if (failure === 'throw') throw new Error('secret');
      return Promise.reject(new Error('secret'));
    });
    expect(await callMerge(context(merge), facts, 'person')).toEqual({
      status: 'not_merged',
      code: 'merge_authority_error',
    });
    expect(merge).toHaveBeenCalledOnce();
  });
  it.each([undefined, 1, 30000])(
    'bounds a hung call at %s and consumes its late rejection',
    async (bound) => {
      vi.useFakeTimers();
      const late = Promise.withResolvers<never>();
      const merge = vi.fn<HostMerge>(() => late.promise);
      const result = callMerge(context(merge, bound), facts, 'person');
      await vi.advanceTimersByTimeAsync(bound ?? 5000);
      expect(await result).toEqual({ status: 'not_merged', code: 'merge_authority_timeout' });
      expect(merge.mock.calls[0]?.[0]?.signal.aborted).toBe(true);
      late.reject(new Error('late'));
      expect(merge).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it('Stop aborts a hung adapter without success or retry', async () => {
    const controller = new AbortController();
    const merge = vi.fn<HostMerge>(() => new Promise(() => {}));
    const result = callMerge(context(merge), facts, 'person', controller.signal);
    await Promise.resolve();
    controller.abort();
    expect(await result).toEqual({ status: 'not_merged', code: 'merge_authority_error' });
    expect(merge.mock.calls[0]?.[0].signal.aborted).toBe(true);
    expect(merge).toHaveBeenCalledOnce();
  });
});

describe('a send outside createUiServer', () => {
  const hook: HostMerge = async () => ({ status: 'pending' });
  // What chatRoutes passes when no server owns the send: every merge field present and undefined.
  const route = {
    identity,
    hosted: true,
    merge: undefined,
    mergeTimeoutMs: undefined,
    mergeServer: undefined,
  };
  it('keeps the engine merge hook and bound, so Autopilot never moves main locally', () => {
    const person = turnPerson({ merge: hook, mergeTimeoutMs: 100 }, route);
    expect(person?.merge).toBe(hook);
    expect(person?.mergeTimeoutMs).toBe(100);
    expect(turnPerson({}, route)?.merge).toBeUndefined();
    expect(turnPerson({}, { ...route, merge: hook })?.merge).toBe(hook);
  });
  it('refuses an engine and a send that name different hooks or bounds', () => {
    const other: HostMerge = async () => ({ status: 'pending' });
    expect(() => turnPerson({ merge: hook }, { ...route, merge: other })).toThrow(/configuration/);
    expect(() =>
      turnPerson(
        { merge: hook, mergeTimeoutMs: 100 },
        { ...route, merge: hook, mergeTimeoutMs: 200 },
      ),
    ).toThrow(/configuration/);
    expect(turnPerson({ merge: hook }, { ...route, merge: hook })?.merge).toBe(hook);
  });
});
