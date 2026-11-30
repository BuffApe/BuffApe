import assert from 'node:assert/strict';
import { renameSync, unlinkSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { readRecord, updateRecord } from './commands/ui/autopilot-records.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { mergeStudio } from './commands/ui/merge-state.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import {
  emptyStudio,
  mergeFixture,
  mergeViewer,
  studioRead,
} from './test/merge-authority-fixture.ts';

// The record is replaced by a rename; a test makes that one call fail the way Windows can.
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});

// A Git that does not answer (a timeout, a failed spawn), for the reads that derive the studio.
const git = vi.hoisted(() => ({ failing: false }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const util = await import('node:util');
  const execute = util.promisify(actual.execFile);
  const execFile = vi.fn(actual.execFile);
  Object.defineProperty(execFile, util.promisify.custom, {
    value: (...args: Parameters<typeof execute>) =>
      git.failing && args[0] === 'git'
        ? Promise.reject(Object.assign(new Error('git timed out'), { killed: true, code: null }))
        : execute(...args),
  });
  return { ...actual, execFile };
});

afterAll(clearProducts);
afterEach(() => {
  git.failing = false;
  vi.restoreAllMocks();
  // Back to the real rename (a mock made from a function resets to that function).
  vi.mocked(renameSync).mockReset();
});
const refuse = () =>
  vi.fn<HostMerge>(async () => ({ status: 'not_merged', code: 'queue.refused' }));
const request = (merge: HostMerge): UiRequest => ({
  req: { headers: {} } as IncomingMessage,
  params: {},
  body: async () => ({ change: 'C-001' }),
  hosted: true,
  identity: { viewer: mergeViewer },
  merge,
});
/** The Merge button: the same route the studio posts to. */
async function click(root: string, merge: HostMerge) {
  const route = mergeRoutes(root)[0];
  assert(route);
  return route.handle(request(merge));
}
/** The merge's own record write and the ask's pass; the next `count` writes fail as a locked file would. */
function failWrites(count: number) {
  const real = vi.mocked(renameSync).getMockImplementation();
  let passed = 0;
  let failed = 0;
  vi.mocked(renameSync).mockImplementation((from, to) => {
    if (passed >= 2 && failed < count) {
      failed++;
      throw Object.assign(new Error('locked'), { code: 'EPERM' });
    }
    passed++;
    return (real ?? renameSync)(from, to);
  });
  return () => vi.mocked(renameSync).mockImplementation(real as typeof renameSync);
}

describe('the write that closes a host refusal', { timeout: 90000 }, () => {
  it('waits out a record lock held past the old two seconds, then records the refusal', async () => {
    const f = mergeFixture();
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const lock = join(f.root, '.git/ape-autopilot/ape-autopilot-record.lock');
    const host = vi.fn<HostMerge>(async () => {
      // Another holder takes the lock after the ask and keeps it for three seconds.
      writeFileSync(lock, 'someone else');
      setTimeout(() => unlinkSync(lock), 3000);
      return { status: 'not_merged', code: 'queue.refused' };
    });
    expect(await click(f.root, host)).toMatchObject({
      status: 409,
      body: { code: 'queue.refused' },
    });
    expect(readRecord(f.root)).toMatchObject({
      pending: [],
      outcomes: [{ change: 'C-001', head: f.head, kind: 'refused', code: 'queue.refused' }],
    });
  });
  it('retries a rename a scanner holds for a moment', async () => {
    const f = mergeFixture();
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    failWrites(2);
    expect(await click(f.root, refuse())).toMatchObject({
      status: 409,
      body: { code: 'queue.refused' },
    });
    expect(readRecord(f.root)).toMatchObject({ pending: [], outcomes: [{ kind: 'refused' }] });
  });
  it('reports a record failure, never the refusal; the wait on file is asked again once it is old enough', async () => {
    const f = mergeFixture();
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const host = refuse();
    const heal = failWrites(Number.POSITIVE_INFINITY);
    const first = await click(f.root, host);
    expect(first).toMatchObject({ status: 409, body: { code: 'merge_record_failed' } });
    expect(JSON.stringify(first)).not.toContain('queue.refused');
    // The wait is still on file, so the studio says so rather than showing a quiet change.
    expect(readRecord(f.root)?.pending).toHaveLength(1);
    const read = { ...studioRead(), merge: host };
    const wait = (await mergeStudio(f.root, emptyStudio(), read)).work?.merges?.[0];
    expect(wait).toMatchObject({ kind: 'waiting' });
    expect(wait?.again).toBeUndefined();
    heal();
    // Inside the bound the wait is held, whichever process asks: no second ask yet.
    expect(await click(f.root, host)).toMatchObject({ status: 202 });
    expect(host).toHaveBeenCalledTimes(1);
    // Then one failed Git read: the state is unknown, not a quiet change with Merge offered.
    updateRecord(f.root, (record) => ({
      ...record,
      pending: record.pending.map((wait) => ({
        ...wait,
        askedAt: new Date(Date.now() - 18_000).toISOString(),
      })),
    }));
    git.failing = true;
    expect((await mergeStudio(f.root, emptyStudio(), read)).work).toBeUndefined();
    git.failing = false;
    expect((await mergeStudio(f.root, emptyStudio(), read)).work?.merges).toMatchObject([
      { kind: 'waiting', again: true },
    ]);
    // Past the bound the host is asked again, once, and this time the refusal is recorded.
    expect(await click(f.root, host)).toMatchObject({
      status: 409,
      body: { code: 'queue.refused' },
    });
    expect(host).toHaveBeenCalledTimes(2);
    expect(readRecord(f.root)).toMatchObject({ pending: [], outcomes: [{ kind: 'refused' }] });
  });
});
