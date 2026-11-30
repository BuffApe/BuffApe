import assert from 'node:assert/strict';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import {
  emptyStudio,
  mergeFixture,
  mergeViewer,
  studioRead,
} from './test/merge-authority-fixture.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// Hooks that run once: right after the first `mainHas` read, or right after the first in-lock guard
// read (the one that compares a commit with the merge's base): a host merge landing in between.
const hooks = vi.hoisted(() => ({
  afterMainHas: undefined as undefined | (() => void),
  afterGuard: undefined as undefined | (() => void),
  snapshots: [] as string[],
}));
vi.mock('./commands/ui/merge-observed.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/merge-observed.ts')>();
  return {
    ...actual,
    mainHas: async (root: string, head: string) => {
      const answer = await actual.mainHas(root, head);
      const after = hooks.afterMainHas;
      hooks.afterMainHas = undefined;
      after?.();
      return answer;
    },
    isAncestor: async (root: string, ancestor: string, of: string) => {
      const answer = await actual.isAncestor(root, ancestor, of);
      // Only the guard compares with a commit; every other caller compares with refs/heads/main.
      const after = of === 'refs/heads/main' ? undefined : hooks.afterGuard;
      if (after) hooks.afterGuard = undefined;
      after?.();
      return answer;
    },
  };
});
// The Snapshot that an observed merge triggers is only recorded here, not run.
vi.mock('./commands/ui/post-merge.ts', async (original) => {
  const actual = await original<typeof import('./commands/ui/post-merge.ts')>();
  return {
    ...actual,
    checkAfterMerge: (...args: Parameters<typeof actual.checkAfterMerge>) => {
      const [, merged, , , change] = args;
      hooks.snapshots.push(`${merged.ok ? merged.commit : 'no'}:${change ?? '-'}`);
      return actual.checkAfterMerge(...args);
    },
  };
});

afterAll(clearProducts);
afterEach(() => {
  hooks.afterMainHas = undefined;
  hooks.afterGuard = undefined;
  hooks.snapshots = [];
  vi.restoreAllMocks();
});

// The ask's timeout (default 5 s) plus the closing wait (12 s), as merge-record.ts defines them.
const bound = 5_000 + 12_000;
/** A wait whose Merge the card still holds back. */
const held = (entry: { kind: string; again?: true } | undefined) => {
  expect(entry).toMatchObject({ kind: 'waiting' });
  expect(entry?.again).toBeUndefined();
};
const pending = () => vi.fn<HostMerge>(async () => ({ status: 'pending' }));

/** One server: its own copy of every module, as a restarted or second process would have. */
async function server(f: ReturnType<typeof mergeFixture>, merge: HostMerge) {
  vi.resetModules();
  const [change, route, state, records, mark] = await Promise.all([
    import('./commands/change-merge.ts'),
    import('./commands/ui/merge-route.ts'),
    import('./commands/ui/merge-state.ts'),
    import('./commands/ui/autopilot-records.ts'),
    import('./commands/ui/merge-record.ts'),
  ]);
  vi.spyOn(change.defaultMergeTools, 'check').mockImplementation(f.check);
  const post = route.mergeRoutes(f.root)[0];
  assert(post);
  const request = {
    req: { headers: {} } as IncomingMessage,
    params: {},
    body: async () => ({ change: 'C-001' }),
    hosted: true,
    identity: { viewer: mergeViewer },
    merge,
  } as UiRequest;
  return {
    /** The Merge button. */
    click: () => post.handle(request),
    /** A state read (a poll or a page load); a reader without the build right records nothing. */
    read: async (readOnly = false) =>
      (await state.mergeStudio(f.root, emptyStudio(), { ...studioRead(readOnly), merge })).work,
    /** What a server killed right after saving its ask leaves behind. */
    leave: () =>
      records.updateRecord(
        f.root,
        mark.ask(undefined, {
          change: 'C-001',
          head: f.head,
          askedAt: new Date().toISOString(),
          revision: 'killed',
          main: f.base,
        }),
      ),
    record: () => records.readRecord(f.root),
    /** A recorded merge of the head at `commit`, as an earlier merge would have left it. */
    settled: (commit: string) =>
      records.updateRecord(f.root, (record) => ({
        ...record,
        outcomes: [
          ...record.outcomes,
          {
            kind: 'merged' as const,
            change: 'C-001',
            head: f.head,
            commit,
            at: new Date().toISOString(),
          },
        ],
      })),
    /** What a server killed inside the merge lock leaves: the lock file, which only a person deletes. */
    lock: async () => {
      const path = await change.lockPath(f.root);
      writeFileSync(path, 'C-001');
      return path;
    },
    /** What the work facts report as `merging` (the real lock, read where the studio reads it). */
    merging: () => change.mergingChange(f.root),
    /** The wait's `askedAt` moved back, as if it had been asked `ms` ago. */
    age: (ms: number) =>
      records.updateRecord(f.root, (record) => ({
        ...record,
        pending: record.pending.map((wait) => ({
          ...wait,
          askedAt: new Date(Date.now() - ms).toISOString(),
        })),
      })),
  };
}

describe('a waiting merge asked again by an explicit click', () => {
  it('holds before the bound, offers the click after it, and never asks on a poll', async () => {
    const f = mergeFixture();
    const host = pending();
    const a = await server(f, host);
    expect(await a.click()).toMatchObject({ status: 202 });
    a.age(bound - 3_000);
    for (let n = 0; n < 3; n++) held((await a.read())?.merges?.[0]);
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
    a.age(bound + 1_000);
    // The waiting card has its Merge back, still showing when it was asked; reads do not ask.
    for (let n = 0; n < 3; n++)
      expect((await a.read())?.merges?.[0]).toMatchObject({
        kind: 'waiting',
        again: true,
        detail: expect.stringContaining('Asked'),
      });
    expect(host).toHaveBeenCalledTimes(1);
  });
  it('asks the same head once more and holds a second click inside one bound', async () => {
    const f = mergeFixture();
    const host = pending();
    const a = await server(f, host);
    await a.click();
    const first = a.record()?.pending[0];
    a.age(bound + 1_000);
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(2);
    const second = a.record()?.pending[0];
    expect(second).toMatchObject({ change: 'C-001', head: f.head });
    expect(second?.revision).not.toBe(first?.revision);
    expect(Date.parse(second?.askedAt ?? '')).toBeGreaterThan(Date.parse(first?.askedAt ?? ''));
    // The record was refreshed: the card holds its button again and a click is held.
    held((await a.read())?.merges?.[0]);
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(2);
  });
  it('after a restart the record alone decides: the card offers Merge and one click asks once', async () => {
    const f = mergeFixture();
    const first = pending();
    await (await server(f, first)).click();
    // A fresh process: none of the earlier one's memory, only the record on disk.
    const host = vi.fn<HostMerge>(async () => ({ status: 'not_merged', code: 'queue.refused' }));
    const b = await server(f, host);
    b.age(bound + 1_000);
    expect((await b.read())?.merges?.[0]).toMatchObject({ kind: 'waiting', again: true });
    expect(host).not.toHaveBeenCalled();
    expect(await b.click()).toMatchObject({ status: 409, body: { code: 'queue.refused' } });
    expect(host).toHaveBeenCalledTimes(1);
    // The answer is recorded: no wait is left, and the refusal is shown.
    expect(b.record()).toMatchObject({ pending: [], outcomes: [{ kind: 'refused' }] });
    expect((await b.read())?.merges).toMatchObject([{ kind: 'refused' }]);
  });
  it('a second server on the same repository asks once between the two', async () => {
    const f = mergeFixture();
    const one = pending();
    const a = await server(f, one);
    await a.click();
    a.age(bound + 1_000);
    const two = pending();
    const b = await server(f, two);
    expect((await b.read())?.merges?.[0]).toMatchObject({ again: true });
    expect(await b.click()).toMatchObject({ status: 202 });
    expect(two).toHaveBeenCalledTimes(1);
    // The first server reads the refreshed record: its button is held and its click is too.
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(one).toHaveBeenCalledTimes(1);
    held((await a.read())?.merges?.[0]);
  });
  it('a server killed mid-ask leaves a record that is asked again after the bound', async () => {
    const f = mergeFixture();
    const host = vi.fn<HostMerge>(async () => ({ status: 'not_merged', code: 'queue.refused' }));
    const b = await server(f, host);
    // The process is gone; only its saved claim is left.
    b.leave();
    expect(await b.click()).toMatchObject({ status: 202 });
    expect(host).not.toHaveBeenCalled();
    b.age(bound + 1_000);
    expect(await b.click()).toMatchObject({ status: 409, body: { code: 'queue.refused' } });
    expect(host).toHaveBeenCalledTimes(1);
    expect(b.record()?.pending).toEqual([]);
  });
  it('does not ask again for a wait main already holds', async () => {
    const f = mergeFixture();
    const host = pending();
    const a = await server(f, host);
    await a.click();
    a.age(bound + 1_000);
    const { git } = await import('./test/autopilot-fixture.ts');
    git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
    expect((await a.read(true))?.merges?.[0]).toMatchObject({ kind: 'merged' });
    expect((await a.read(true))?.merges?.[0]?.again).toBeUndefined();
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
  });
  it('a host merge landing after the re-ask check is neither asked nor lost', async () => {
    const f = mergeFixture();
    const host = pending();
    const a = await server(f, host);
    await a.click();
    const first = a.record()?.pending[0];
    a.age(bound + 1_000);
    const { git } = await import('./test/autopilot-fixture.ts');
    hooks.afterMainHas = () => git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
    // Main holds the head by the time the merge reads it: the host is not asked and nothing is rewritten.
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
    expect(a.record()?.pending[0]?.revision).toBe(first?.revision);
    // The next read records the merge and ends the wait.
    expect((await a.read())?.merges?.[0]).toMatchObject({ kind: 'merged' });
    expect(a.record()).toMatchObject({ pending: [], outcomes: [{ kind: 'merged' }] });
  });
  it('a stale click on a second server never erases the merge the first recorded', async () => {
    const f = mergeFixture();
    const { git } = await import('./test/autopilot-fixture.ts');
    let calls = 0;
    const host = vi.fn<HostMerge>(async (input) => {
      calls++;
      if (calls === 1) return { status: 'pending' };
      git(f.root, 'reset', '--hard', input.candidate);
      return { status: 'merged', head: input.head, receipt: `receipt ${calls}` };
    });
    const a = await server(f, host);
    await a.click();
    a.age(bound + 1_000);
    expect(await a.click()).toMatchObject({ status: 200 });
    const done = a.record();
    expect(done).toMatchObject({
      pending: [],
      outcomes: [{ kind: 'merged', receipt: 'receipt 2' }],
    });
    // A page that has not seen it: the second server's click asks nothing and changes nothing.
    const b = await server(f, host);
    expect(await b.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(2);
    expect(b.record()).toEqual(done);
  });
  it('a server killed holding the merge lock leaves the lock: no Merge is offered and a click names it', async () => {
    const f = mergeFixture();
    const host = pending();
    const a = await server(f, host);
    a.leave();
    const lock = await a.lock();
    a.age(bound + 1_000);
    try {
      // The lock is the real one: the wait is old enough, but `merging` still holds every Merge.
      expect(await a.merging()).toBe('C-001');
      expect((await a.read())?.merges?.[0]).toMatchObject({ kind: 'waiting', again: true });
      const click = await a.click();
      expect(click).toMatchObject({ status: 409 });
      expect((click.body as { detail: string }).detail).toContain('.git/ape-merge.lock');
      expect(JSON.stringify(click.body)).not.toContain(f.root);
      expect(host).not.toHaveBeenCalled();
    } finally {
      if (existsSync(lock)) unlinkSync(lock);
    }
    // Once the person has deleted the file, one click asks once.
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
  });
  it('a host merge landing at the in-lock guard is still observed, and the wait settles', async () => {
    const f = mergeFixture();
    const { git } = await import('./test/autopilot-fixture.ts');
    const host = pending();
    const a = await server(f, host);
    await a.click();
    a.age(bound + 1_000);
    hooks.afterGuard = () => git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
    // The merge landed after the check against the old base: the host is not asked and the click
    // is refused as changed.
    expect(await a.click()).toMatchObject({
      status: 409,
      body: { code: 'merge_artifact_changed' },
    });
    expect(host).toHaveBeenCalledTimes(1);
    // The wait keeps the base the click verified, not the main the host just made.
    expect(a.record()?.pending[0]?.main).toBe(f.base);
    // The next read sees the merge, records it, ends the wait and triggers the Snapshot.
    hooks.snapshots = [];
    expect((await a.read())?.merges?.[0]).toMatchObject({ kind: 'merged' });
    expect(a.record()).toMatchObject({ pending: [], outcomes: [{ kind: 'merged' }] });
    expect(hooks.snapshots).toEqual([`${git(f.root, 'rev-parse', 'refs/heads/main')}:C-001`]);
  });
  it('a merge a person has rewound is asked again, once', async () => {
    const f = mergeFixture();
    const { git } = await import('./test/autopilot-fixture.ts');
    let calls = 0;
    const host = vi.fn<HostMerge>(async (input) => {
      calls++;
      if (calls > 1) return { status: 'pending' };
      git(f.root, 'reset', '--hard', input.candidate);
      return { status: 'merged', head: input.head, receipt: 'receipt 1' };
    });
    const a = await server(f, host);
    expect(await a.click()).toMatchObject({ status: 200 });
    expect(a.record()).toMatchObject({ outcomes: [{ kind: 'merged' }] });
    // The person undoes the merge: the recorded commit is no longer in main.
    git(f.root, 'reset', '--hard', f.base);
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(2);
    expect(a.record()?.pending).toMatchObject([{ change: 'C-001', head: f.head, main: f.base }]);
    // That ask is now the wait: a second click is held.
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(2);
  });
  it('a merge whose commit Git has pruned after a rewind is asked again, once, and can merge', async () => {
    const f = mergeFixture();
    const { git } = await import('./test/autopilot-fixture.ts');
    let calls = 0;
    const host = vi.fn<HostMerge>(async (input) => {
      calls++;
      git(f.root, 'merge', '--no-ff', '--no-edit', '-m', `host merge ${calls}`, input.head);
      return { status: 'merged', head: input.head, receipt: `receipt ${calls}` };
    });
    const a = await server(f, host);
    expect(await a.click()).toMatchObject({ status: 200 });
    const recorded = (a.record()?.outcomes ?? []).flatMap((o) =>
      'commit' in o ? [o.commit] : [],
    )[0];
    assert(recorded);
    // The person rewinds main; the reflog expires and gc prunes the merge commit.
    git(f.root, 'reset', '--hard', f.base);
    const orig = join(f.root, '.git', 'ORIG_HEAD');
    if (existsSync(orig)) unlinkSync(orig);
    git(f.root, 'reflog', 'expire', '--expire=now', '--expire-unreachable=now', '--all');
    git(f.root, 'gc', '--prune=now', '-q');
    expect(() => git(f.root, 'cat-file', '-e', recorded)).toThrow();
    // The click is not held for a commit Git no longer has: the host is asked and merges again.
    expect(await a.click()).toMatchObject({ status: 200 });
    expect(host).toHaveBeenCalledTimes(2);
    expect(a.record()).toMatchObject({
      pending: [],
      outcomes: [{ kind: 'merged', receipt: 'receipt 2' }],
    });
    // A restarted server agrees, and a further click asks nothing.
    const b = await server(f, host);
    expect(await b.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(2);
  });
  it('a recorded merge whose commit Git does not know is asked again, once', async () => {
    const f = mergeFixture();
    const host = pending();
    const a = await server(f, host);
    a.settled('ab'.repeat(20));
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
    expect(a.record()?.pending).toMatchObject([{ change: 'C-001', head: f.head }]);
    // The ask is now the wait: a second click is held.
    expect(await a.click()).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
  });
});
