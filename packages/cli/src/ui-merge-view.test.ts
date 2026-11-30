import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { mergeOne } from './commands/change-merge.ts';
import { readRecord } from './commands/ui/autopilot-records.ts';
import { type HostMerge, mergeContext } from './commands/ui/merge-authority.ts';
import { delegatedTools } from './commands/ui/merge-delegation.ts';
import * as observations from './commands/ui/merge-observed.ts';
import { mergeStudio } from './commands/ui/merge-state.ts';
import { clearProducts, commit, git, put } from './test/autopilot-fixture.ts';
import { snapshotStudio } from './test/autopilot-snapshot.ts';
import { emptyStudio, mergeFixture, studioRead } from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());

/** The host: C-001 answers at once and merges; any other change is queued. */
function queue(root: string) {
  return vi.fn<HostMerge>(async (input) => {
    if (input.change !== 'C-001') return { status: 'pending' };
    git(root, 'reset', '--hard', input.candidate);
    return { status: 'merged', head: input.head, receipt: '<b>queue receipt</b>' };
  });
}
type Fixture = ReturnType<typeof mergeFixture>;
const delegate = (f: Fixture, host: HostMerge, change: string) =>
  mergeOne(f.root, change, delegatedTools(f.root, f.tools, mergeContext(f.person(host))));
function second(f: Fixture) {
  const path = join(f.root, '.ape/second');
  git(f.root, 'worktree', 'add', '-qb', 'change/C-002-second', path, 'main');
  put(path, 'second.txt', 'second');
  return commit(path);
}
const merges = async (f: Fixture, readOnly = false) =>
  (await mergeStudio(f.root, emptyStudio(), studioRead(readOnly))).work?.merges;
const recordBytes = (f: Fixture) => JSON.stringify(readRecord(f.root));

describe('the derived merge view', { timeout: 30000 }, () => {
  it('a stalled ordinary poll cannot replace a later receipt: nothing is stored to go stale', async () => {
    const f = mergeFixture();
    const snapshot = snapshotStudio(f.root);
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    await delegate(f, host, 'C-001');
    const read = observations.observedGit;
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let stalled = false;
    vi.spyOn(observations, 'observedGit').mockImplementation(async (cwd, args) => {
      if (!stalled && args[0] === 'for-each-ref') {
        stalled = true;
        entered.resolve();
        await resume.promise;
      }
      return read(cwd, args);
    });
    try {
      // The slow poll has read the wait and not yet Git.
      const slow = merges(f, true);
      await entered.promise;
      git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
      const receipt = await merges(f);
      expect(receipt).toMatchObject([{ change: 'C-001', kind: 'merged' }]);
      const settled = recordBytes(f);
      resume.resolve();
      await slow;
      // The late poll wrote nothing, and every later read agrees with the one that saw the merge.
      expect(recordBytes(f)).toBe(settled);
      expect(await merges(f, true)).toEqual(receipt);
      expect(await merges(f)).toEqual(receipt);
      expect(
        Object.keys(snapshot.runner.all()).filter((id) => id.startsWith('host-merge:')),
      ).toEqual([]);
      expect(host).toHaveBeenCalledOnce();
    } finally {
      resume.resolve();
      snapshot.close();
    }
  });
  it('each change shows its own outcome: C-001 receipt, then C-002 pending and completed', async () => {
    const f = mergeFixture();
    const host = queue(f.root);
    expect(await delegate(f, host, 'C-001')).toMatchObject({
      ok: true,
      receipt: '<b>queue receipt</b>',
    });
    const head = second(f);
    expect(await delegate(f, host, 'C-002')).toMatchObject({ status: 'pending' });
    expect(await merges(f)).toMatchObject([
      {
        change: 'C-001',
        head: f.head,
        kind: 'merged',
        detail: expect.stringContaining('queue receipt'),
      },
      { change: 'C-002', head, kind: 'waiting' },
    ]);
    git(f.root, 'merge', '--no-ff', '--no-edit', head);
    const done = await merges(f);
    expect(done).toMatchObject([
      {
        change: 'C-001',
        head: f.head,
        kind: 'merged',
        detail: expect.stringContaining('queue receipt'),
      },
      { change: 'C-002', head, kind: 'merged', detail: `The host merged ${head.slice(0, 12)}.` },
    ]);
    expect(done?.[1]?.detail).not.toContain('queue receipt');
    expect(host).toHaveBeenCalledTimes(2);
  });
  it('one read shows a change finishing and another entering its wait', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    expect(await delegate(f, host, 'C-001')).toMatchObject({ status: 'pending' });
    const head = second(f);
    expect(await delegate(f, host, 'C-002')).toMatchObject({ status: 'pending' });
    git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
    const both = await merges(f);
    expect(both?.map((entry) => [entry.change, entry.kind])).toEqual([
      ['C-001', 'merged'],
      ['C-002', 'waiting'],
    ]);
    expect(both?.[1]?.head).toBe(head);
    expect(readRecord(f.root)?.pending.map((entry) => entry.change)).toEqual(['C-002']);
  });
  it('a merged outcome stays shown while main holds its commit, even after the branch moved', async () => {
    const f = mergeFixture();
    const host = queue(f.root);
    await delegate(f, host, 'C-001');
    put(f.tree, 'next.txt', 'new head');
    commit(f.tree);
    // The branch moved after the merge: the outcome still shows, because main contains it.
    expect(await merges(f)).toMatchObject([{ change: 'C-001', kind: 'merged' }]);
  });
  it('ordinary reads never write: the record file and the lock stay as they are', async () => {
    const f = mergeFixture();
    await delegate(
      f,
      vi.fn<HostMerge>(async () => ({ status: 'pending' })),
      'C-001',
    );
    const before = recordBytes(f);
    const reads = await Promise.all(Array.from({ length: 12 }, () => merges(f, true)));
    expect(new Set(reads.map((entries) => JSON.stringify(entries))).size).toBe(1);
    expect(recordBytes(f)).toBe(before);
  });
});
