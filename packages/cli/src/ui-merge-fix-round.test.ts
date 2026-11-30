import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools, locked, lockPath } from './commands/change-merge.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { automaticMerge } from './commands/ui/autopilot-merge.ts';
import * as records from './commands/ui/autopilot-records.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import * as observations from './commands/ui/merge-observed.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeStudio } from './commands/ui/merge-state.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { snapshotFiles } from './commands/ui/snapshot-evidence.ts';
import * as snapshotLocks from './commands/ui/snapshot-lock.ts';
import { clearProducts, commit, git, put } from './test/autopilot-fixture.ts';
import { freshSnapshot, snapshotStudio } from './test/autopilot-snapshot.ts';
import {
  emptyStudio,
  fixtureHost,
  mergeFixture,
  mergeViewer,
  studioRead,
} from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());
const pendingHost = () => vi.fn<HostMerge>(async () => ({ status: 'pending' }));
async function publishQueued(root: string, host: ReturnType<typeof pendingHost>) {
  const queued = host.mock.calls[0]?.[0];
  assert(queued);
  expect(await fixtureHost(root)(queued)).toMatchObject({ status: 'merged' });
}
const request = (merge?: HostMerge): UiRequest => ({
  req: { headers: {} } as IncomingMessage,
  params: {},
  body: async () => ({ change: 'C-001' }),
  hosted: Boolean(merge),
  identity: { viewer: mergeViewer },
  ...(merge ? { merge } : {}),
});
function corruptRecord(root: string) {
  const key = createHash('sha256')
    .update(git(root, 'rev-parse', '--show-prefix'))
    .digest('hex');
  put(root, `.git/ape-autopilot/${key}.json`, '{ unreadable');
}
/** Every write after the ask fails, as a busy or locked record file would. */
function failSettling() {
  const update = records.updateRecord;
  let asked = false;
  return vi.spyOn(records, 'updateRecord').mockImplementation((root, apply) => {
    if (asked) throw Object.assign(new Error('busy file'), { code: 'EBUSY' });
    asked = true;
    return update(root, apply);
  });
}
function fixtureSnapshotLocks() {
  const take = snapshotLocks.takeSnapshotLock;
  const identity = { pid: process.pid, started: 'fixture-start' };
  const facts = { own: async () => identity, read: async () => identity };
  vi.spyOn(snapshotLocks, 'takeSnapshotLock').mockImplementation((path) => take(path, facts));
}

describe('MG14 safety fixes', { timeout: 30000 }, () => {
  it('a failed record write after an observed merge keeps the merge and its exact-main Snapshot gate', async () => {
    const f = mergeFixture('feature.txt', true);
    const snapshot = snapshotStudio(f.root);
    const recordsWrite = failSettling();
    try {
      const result = await automaticMerge(
        f.root,
        'C-001',
        f.person(fixtureHost(f.root)),
        () => true,
        f.tools,
      );
      const main = git(f.root, 'rev-parse', 'main');
      expect(result).toMatchObject({ ok: true, commit: main, revert: `git revert -m 1 ${main}` });
      expect(snapshot.calls).toHaveLength(1);
      expect((await snapshot.state()).runs['post-merge']?.state).toBe('passed');
      // The wait is still on file: the next read finds main holding the head and settles it.
      expect(records.readRecord(f.root)?.pending[0]?.main).toBe(f.base);
      recordsWrite.mockRestore();
      await mergeStudio(f.root, emptyStudio(), studioRead());
      expect(records.readRecord(f.root)?.pending).toEqual([]);
    } finally {
      snapshot.close();
    }
  });
  it('reports a record failure, not the host refusal, if the record write fails', async () => {
    const f = mergeFixture();
    failSettling();
    expect(
      await automaticMerge(
        f.root,
        'C-001',
        f.person(async () => ({ status: 'not_merged', code: 'queue.refused' })),
        () => true,
        f.tools,
      ),
    ).toMatchObject({ ok: false, code: 'merge_record_failed' });
    expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
  });
  it('keeps the refusal of the ask, shown for this head only', async () => {
    const f = mergeFixture();
    await automaticMerge(
      f.root,
      'C-001',
      f.person(async () => ({ status: 'not_merged', code: 'queue.refused' })),
      () => true,
      f.tools,
    );
    expect(records.readRecord(f.root)).toMatchObject({
      pending: [],
      outcomes: [{ change: 'C-001', head: f.head, kind: 'refused', code: 'queue.refused' }],
    });
    const merges = (await mergeStudio(f.root, emptyStudio(), studioRead())).work?.merges;
    expect(merges).toMatchObject([
      { kind: 'refused', detail: expect.stringContaining('queue.refused') },
    ]);
    put(f.tree, 'next.txt', 'new head');
    commit(f.tree);
    expect((await mergeStudio(f.root, emptyStudio(), studioRead())).work?.merges).toEqual([]);
  });
  it.each([false, true])(
    'unreadable records fail closed only with a merge hook (%s)',
    async (hook) => {
      const f = mergeFixture();
      const host = pendingHost();
      corruptRecord(f.root);
      vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
      const current = emptyStudio();
      const req = request(hook ? host : undefined);
      const projected = await mergeStudio(f.root, current, req);
      expect(projected.work).toBe(hook ? undefined : current.work);
      const route = mergeRoutes(f.root)[0];
      assert(route);
      if (hook) {
        await expect(route.handle(req)).rejects.toThrow('autopilot_record_unknown');
        expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
      } else {
        expect(await route.handle(req)).toMatchObject({ status: 200, body: { ok: true } });
        expect(git(f.root, 'rev-parse', 'main^2')).toBe(f.head);
      }
      expect(host).not.toHaveBeenCalled();
    },
  );
  it.each(['pending', 'not_merged'] as const)(
    'temporary cleanup cannot replace a delegated %s answer',
    async (status) => {
      const f = mergeFixture();
      const run = f.tools.git;
      f.tools.git = async (cwd, args) => {
        if (args[0] === 'worktree' && args[1] === 'remove')
          throw Object.assign(new Error('busy checkout'), { code: 'EBUSY' });
        return run(cwd, args);
      };
      const host: HostMerge = async () =>
        status === 'pending' ? { status } : { status, code: 'queue.refused' };
      const result = await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools);
      expect(result).toMatchObject(
        status === 'pending' ? { status: 'pending' } : { code: 'queue.refused' },
      );
      expect(git(f.root, 'rev-parse', 'main')).toBe(f.base);
    },
  );
  it.each(['same', 'ancestor'])(
    'an unrelated move never integrates a head already in base (%s)',
    async (prior) => {
      const f = mergeFixture();
      if (prior === 'same') git(f.root, 'reset', '--hard', f.head);
      else git(f.root, 'merge', '--no-ff', '--no-edit', f.head);
      const base = git(f.root, 'rev-parse', 'main');
      put(f.root, 'unrelated.txt', 'unrelated');
      const main = commit(f.root);
      const result = await observations.observeMerge(
        f.root,
        { head: f.head, base },
        { status: 'merged', head: f.head, receipt: 'claim' },
      );
      expect(result).toMatchObject({ ok: false, code: 'merge_not_observed', commit: main });
      expect(result).not.toHaveProperty('revert');
    },
  );
  it('Autopilot shows a host refusal code once', async () => {
    const f = mergeFixture();
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const store = new ChatStore(f.root);
    const chat = store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
    await finishAutopilot(
      f.root,
      {
        chat,
        person: f.person(async () => ({ status: 'not_merged', code: 'queue.denied' })),
        tree: f.tree,
        contained: false,
        stopped: false,
        fallback: false,
        images: [],
      },
      store,
    );
    expect(
      chat.messages
        .map((entry) => entry.text)
        .join('\n')
        .match(/queue\.denied/g),
    ).toHaveLength(1);
  });
});

describe('MG14 an observed merge and its Snapshot', { timeout: 30000 }, () => {
  it('keeps the merge when the Snapshot is busy: recorded, not passed, never shown as healthy', async () => {
    const f = mergeFixture('feature.txt', true);
    const host = pendingHost();
    const snapshot = snapshotStudio(f.root);
    fixtureSnapshotLocks();
    await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools);
    const held = await snapshotLocks.takeSnapshotLock(snapshotFiles(f.root).lock);
    await publishQueued(f.root, host);
    try {
      await mergeStudio(f.root, emptyStudio(), studioRead());
      expect(records.readRecord(f.root)?.pending).toEqual([]);
      expect(records.readRecord(f.root)?.outcomes).toMatchObject([{ kind: 'merged' }]);
      expect(snapshot.calls).toEqual([]);
      expect((await snapshot.state()).runs['post-merge']?.state).toBe('failed');
    } finally {
      held.release();
      snapshot.close();
    }
  });
  it('releases the merge lock before the Snapshot runs', async () => {
    const f = mergeFixture('feature.txt', true);
    const host = pendingHost();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const snapshot = snapshotStudio(f.root, async (root, commitId) => {
      entered.resolve();
      await resume.promise;
      return freshSnapshot(root, commitId);
    });
    fixtureSnapshotLocks();
    await automaticMerge(f.root, 'C-001', f.person(host), () => true, f.tools);
    await publishQueued(f.root, host);
    try {
      await mergeStudio(f.root, emptyStudio(), studioRead());
      await entered.promise;
      expect(existsSync(await lockPath(f.root))).toBe(false);
      expect(
        await locked(f.root, 'C-002', defaultMergeTools, async () => ({
          ok: true,
          commit: git(f.root, 'rev-parse', 'main'),
        })),
      ).toMatchObject({ ok: true });
    } finally {
      resume.resolve();
      await vi.waitFor(
        async () => expect((await snapshot.state()).runs['post-merge']?.state).toBe('passed'),
        { timeout: 20_000, interval: 250 },
      );
      snapshot.close();
    }
  });
});
