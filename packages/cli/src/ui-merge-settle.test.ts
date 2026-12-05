import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { automaticMerge } from './commands/ui/autopilot-merge.ts';
import { readRecord, updateRecord } from './commands/ui/autopilot-records.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import { mergeHoldPath, writeMergeHold } from './commands/ui/merge-hold.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeStudio, waited } from './commands/ui/merge-state.ts';
import { settleHostMerge } from './commands/ui/server.ts';
import { clearProducts, commit, git, put } from './test/autopilot-fixture.ts';
import { snapshotStudio } from './test/autopilot-snapshot.ts';
import { emptyStudio, mergeFixture, studioRead } from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
const pendingHost = () => vi.fn<HostMerge>(async () => ({ status: 'pending' }));

/** An Autopilot ask the host answered `pending`, with the claim only the host was given. */
async function waiting(prototype = false) {
  const f = mergeFixture('feature.txt', prototype);
  const host = pendingHost();
  expect(await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools)).toMatchObject({
    status: 'pending',
  });
  const claim = host.mock.calls[0]?.[0].claim;
  assert(claim);
  return { ...f, host, claim };
}
const merges = async (root: string) =>
  (await mergeStudio(root, emptyStudio(), studioRead())).work?.merges;

describe('a host settles its queued Autopilot merge', { timeout: 60_000 }, () => {
  it('settles as merged once the host names the exact claim and main holds its head', async () => {
    const f = await waiting(true);
    const snapshot = snapshotStudio(f.root);
    try {
      git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
      const main = git(f.root, 'rev-parse', 'main');
      expect(
        await settleHostMerge(f.root, {
          change: 'C-001',
          head: f.head,
          claim: f.claim,
          outcome: 'merged',
        }),
      ).toEqual({ status: 'merged' });
      expect(await merges(f.root)).toMatchObject([{ kind: 'merged' }]);
      await vi.waitFor(() => expect(snapshot.calls).toHaveLength(1), { timeout: 20_000 });
      expect(readRecord(f.root)).toMatchObject({
        pending: [],
        outcomes: [{ change: 'C-001', head: f.head, kind: 'merged', commit: main }],
      });
    } finally {
      snapshot.close();
    }
  });

  it('refuses another head, another change, a caller without the claim, a held repository and main holding only an ancestor', async () => {
    const f = await waiting();
    git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
    const settle = (over: object) =>
      settleHostMerge(f.root, {
        change: 'C-001',
        head: f.head,
        claim: f.claim,
        outcome: 'merged',
        ...over,
      });
    const base = git(f.root, 'rev-parse', 'main^1');
    expect(await settle({ head: base })).toMatchObject({ code: 'merge_settle_unknown' });
    expect(await settle({ change: 'C-002' })).toMatchObject({ code: 'merge_settle_unknown' });
    // Not the host: a caller that does not hold the claim the host was given.
    expect(await settle({ claim: 'guessed' })).toMatchObject({ code: 'merge_settle_unknown' });
    expect(await settle({ outcome: 'not_merged', code: 'autopilot_merge_held' })).toMatchObject({
      code: 'merge_settle_invalid',
    });
    // No HTTP route settles: people reach the studio only through its routes.
    expect(mergeRoutes(f.root).some(({ path }) => path.includes('settle'))).toBe(false);
    expect(await merges(f.root)).toEqual([]);
    expect(readRecord(f.root)?.pending).toMatchObject([{ change: 'C-001', head: f.head }]);
    expect(readRecord(f.root)?.pending[0]?.published).toBeUndefined();
    // A hold written after the ask ends the claim, even one main already holds.
    const hold = mergeHoldPath(f.root);
    assert(hold);
    await writeMergeHold(hold, true);
    expect(await settle({})).toMatchObject({ status: 'refused', code: 'autopilot_merge_held' });
    await writeMergeHold(hold, false);
    expect(await settle({})).toMatchObject({ code: 'merge_settle_unknown' });
    expect(readRecord(f.root)?.pending).toEqual([]);
  });

  it('refuses while main holds only an ancestor of the claimed head', async () => {
    const f = mergeFixture();
    const first = f.head;
    put(f.tree, 'second.txt', 'second\n');
    const head = commit(f.tree);
    const host = pendingHost();
    await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools);
    const claim = host.mock.calls[0]?.[0].claim;
    assert(claim);
    git(f.root, 'merge', '--no-ff', '--no-edit', first);
    expect(
      await settleHostMerge(f.root, { change: 'C-001', head, claim, outcome: 'merged' }),
    ).toMatchObject({ status: 'refused', code: 'merge_not_observed' });
    expect(readRecord(f.root)?.pending[0]?.published).toBeUndefined();
    expect(await merges(f.root)).toMatchObject([{ kind: 'waiting' }]);
  });

  it('records a host refusal and leaves a person-level claim alone', async () => {
    const f = await waiting();
    expect(
      await settleHostMerge(f.root, {
        change: 'C-001',
        head: f.head,
        claim: f.claim,
        outcome: 'not_merged',
        code: 'queue_checks_failed',
      }),
    ).toEqual({ status: 'not_merged' });
    expect(readRecord(f.root)).toMatchObject({
      pending: [],
      outcomes: [{ kind: 'refused', code: 'queue_checks_failed' }],
    });
    const person = await waiting();
    updateRecord(person.root, (record) => ({
      ...record,
      pending: record.pending.map(({ automatic: _, ...entry }) => entry),
    }));
    git(person.root, 'merge', '--no-ff', '--no-edit', person.head);
    expect(
      await settleHostMerge(person.root, {
        change: 'C-001',
        head: person.head,
        claim: person.claim,
        outcome: 'merged',
      }),
    ).toMatchObject({ code: 'merge_settle_unknown' });
  });

  it('a person withdraws a waiting claim and Autopilot asks again', async () => {
    const f = await waiting();
    const route = mergeRoutes(f.root).find(({ path }) => path === '/api/merge/withdraw');
    assert(route);
    const withdraw = () =>
      route.handle({
        req: {} as IncomingMessage,
        params: {},
        body: async () => ({ change: 'C-001' }),
        ...f.person(),
      });
    expect(await withdraw()).toMatchObject({ status: 200, body: { ok: true } });
    expect(readRecord(f.root)?.pending).toEqual([]);
    expect(await withdraw()).toMatchObject({ status: 409 });
    expect(
      await settleHostMerge(f.root, {
        change: 'C-001',
        head: f.head,
        claim: f.claim,
        outcome: 'merged',
      }),
    ).toMatchObject({ code: 'merge_settle_unknown' });
    await automaticMerge(f.root, 'C-001', f.person(f.host), () => true, f.tools);
    expect(f.host).toHaveBeenCalledTimes(2);
    expect(f.host.mock.calls[1]?.[0].claim).not.toBe(f.claim);
  });

  it.each([
    ['en', '5 minutes ago'],
    ['es', 'hace 5 minutos'],
  ])('shows how long a claim has waited (%s)', async (locale, text) => {
    vi.stubEnv('LC_ALL', locale);
    const f = await waiting();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * 60_000 + 1_000 });
    const [entry] = (await merges(f.root)) ?? [];
    expect(entry).toMatchObject({ kind: 'waiting' });
    expect(entry?.detail).toContain(text);
    const at = '2026-12-04T10:00:00.000Z';
    expect(waited(at, Date.parse(at) + 3 * 3_600_000)).toEqual({ minutes: 180, hours: 3 });
  });
});
