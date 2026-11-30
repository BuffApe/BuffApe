import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StudioState, WorkFacts } from '@buffcore/contracts/workbench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { primeRecordLocation } from './commands/ui/autopilot-records.ts';
import { factsChanged } from './commands/ui/merge-events.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';
import { studioState } from './commands/ui/studio-state.ts';

// The running studio's cached state (HOT93): Git is stubbed, the cache is real.
const mocks = vi.hoisted(() => ({
  workFacts: vi.fn(),
  readPlan: vi.fn(),
  readReleaseProofAsync: vi.fn(),
  agentLevels: vi.fn(),
  planningSaveFiles: vi.fn(),
  mergeStudio: vi.fn(),
}));
vi.mock('./commands/ui/worktrees.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/worktrees.ts')>()),
  workFacts: mocks.workFacts,
}));
vi.mock('./commands/ui/plan-files.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/plan-files.ts')>()),
  readPlan: mocks.readPlan,
}));
vi.mock('./commands/ui/release-fact.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/release-fact.ts')>()),
  readReleaseProofAsync: mocks.readReleaseProofAsync,
}));
vi.mock('./commands/agents-file.ts', async (original) => ({
  ...(await original<typeof import('./commands/agents-file.ts')>()),
  agentLevels: mocks.agentLevels,
}));
vi.mock('./commands/ui/save-route.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/save-route.ts')>()),
  planningSaveFiles: mocks.planningSaveFiles,
}));
vi.mock('./commands/ui/merge-state.ts', async (original) => ({
  ...(await original<typeof import('./commands/ui/merge-state.ts')>()),
  mergeStudio: mocks.mergeStudio,
}));

const roots: string[] = [];
const tick = () => new Promise((done) => setTimeout(done, 5));
const never = () => new Promise<never>(() => {});
const commit = 'a'.repeat(40);
const work: WorkFacts = { worktrees: [], clashes: [], merging: null, autopilotMergeHeld: false };
const plan = {
  brief: null,
  milestones: [],
  changes: [
    {
      id: 'C-001',
      title: 'First',
      milestone: 'M-001',
      type: 'feature',
      dependsOn: [],
      touches: [],
      branch: 'change/C-001-first',
      state: 'started' as const,
      places: { revision: 'r1', grants: [] },
    },
  ],
  journeys: [],
  brand: null,
};
const passed = { target: { root: '', commit, required: true } };

function root() {
  const dir = mkdtempSync(join(tmpdir(), 'buffcore-cache-'));
  roots.push(dir);
  return dir;
}
const options = (dir: string) => ({
  product: 'Fixture',
  stack: new Stack(dir, { app: '', admin: '', api: '' }),
  runner: { all: () => ({}) } as never,
  plan: () => ({ seeds: [], changes: [], prototypeHome: false }),
});
const viewer = (name: string) =>
  ({ hosted: true, identity: { viewer: { name, role: 'owner', rights: 'all' } } }) as never;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.workFacts.mockResolvedValue(work);
  mocks.readPlan.mockResolvedValue(plan);
  mocks.readReleaseProofAsync.mockResolvedValue(passed);
  mocks.agentLevels.mockResolvedValue({ committed: 'guide', effective: 'guide' });
  mocks.planningSaveFiles.mockImplementation(async (_root: string, who?: { name: string }) => [
    `${who?.name ?? 'local'}.md`,
  ]);
});
afterEach(() => {
  vi.useRealTimers();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('the cached studio state', () => {
  it('keeps each hosted viewer their own facts and joins one read of the shared ones', async () => {
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    const [ann, bob] = await Promise.all([poll(viewer('ann')), poll(viewer('bob'))]);
    expect(ann.plan?.unsaved).toEqual(['ann.md']);
    expect(bob.plan?.unsaved).toEqual(['bob.md']);
    // Two viewers, two caches, one Git round for the worktrees, the plan, the proof and the levels.
    for (const read of [mocks.workFacts, mocks.readPlan, mocks.readReleaseProofAsync])
      expect(read).toHaveBeenCalledTimes(1);
    expect(mocks.agentLevels).toHaveBeenCalledTimes(1);
    expect(mocks.planningSaveFiles).toHaveBeenCalledTimes(2);
  });

  it('shows a fact whose read failed as unknown, never as its last healthy answer', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    const healthy = await poll();
    expect(healthy.stale).toBeUndefined();
    expect(healthy.work).toEqual(work);
    expect(healthy.plan?.changes[0]?.places).toBeDefined();
    expect(healthy.plan?.unsaved).toEqual(['local.md']);
    expect(healthy.effectiveLevel).toBe('guide');
    expect(healthy.release?.state).toBe('passed');
    // Three seconds on, the reads fail: still within twice the interval, so only the failure marks them.
    vi.advanceTimersByTime(3000);
    mocks.workFacts.mockResolvedValue(undefined);
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    mocks.planningSaveFiles.mockRejectedValue(new Error('git'));
    await poll();
    await tick();
    const failed = await poll();
    expect(failed.stale?.map((entry) => entry.fact)).toEqual(['work']);
    expect(failed.work).toBeUndefined();
    expect(failed.plan?.changes.map((change) => change.id)).toEqual(['C-001']);
    expect(failed.plan?.changes[0]?.places).toBeUndefined();
    // The level and the unsaved files are steady (below): they keep the last good for the bound.
    expect(failed.plan?.unsaved).toEqual(['local.md']);
    expect(failed.effectiveLevel).toBe('guide');
  });

  it('replaces the release proof when its read fails: a failed post-merge run, never the old pass', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    expect((await poll()).release?.state).toBe('passed');
    vi.advanceTimersByTime(3000);
    mocks.readReleaseProofAsync.mockResolvedValue({ unread: true });
    await poll();
    await tick();
    const after = await poll();
    expect(after.release).toBeUndefined();
    expect(after.runs['post-merge']?.state).toBe('failed');
    expect(after.stale).toBeUndefined();
  });

  it('shows every fact unknown when a refresh never answers and the facts grow old', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    expect((await poll()).release?.state).toBe('passed');
    vi.advanceTimersByTime(3000);
    for (const read of [mocks.workFacts, mocks.readPlan, mocks.readReleaseProofAsync])
      read.mockImplementation(never);
    mocks.agentLevels.mockImplementation(never);
    mocks.planningSaveFiles.mockImplementation(never);
    await poll();
    vi.advanceTimersByTime(10_000);
    const old = await poll();
    expect(old.stale?.map((entry) => entry.fact)).toContain('release');
    expect(old.release).toBeUndefined();
    expect(old.runs['post-merge']?.state).toBe('failed');
    expect(old.work).toBeUndefined();
    // Slow, not failed: the level is steady for the bound, then unknown.
    expect(old.effectiveLevel).toBe('guide');
    vi.advanceTimersByTime(31_000);
    const older = await poll();
    expect(older.effectiveLevel).toBeUndefined();
    expect(older.stale?.map((entry) => entry.fact)).toContain('levels');
  });
});

describe('the steady level and unsaved files (F94)', () => {
  const ids = (state: StudioState) => state.stale?.map((entry) => entry.fact).sort();
  const level = (state: StudioState) => [state.committedLevel, state.effectiveLevel];

  it('keeps the last good level across one failed read, and across a slow refresh', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    expect(level(await poll())).toEqual(['guide', 'guide']);
    vi.advanceTimersByTime(3000);
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    mocks.planningSaveFiles.mockRejectedValue(new Error('git'));
    await poll();
    await tick();
    const failed = await poll();
    expect(level(failed)).toEqual(['guide', 'guide']);
    expect(failed.plan?.unsaved).toEqual(['local.md']);
    expect(ids(failed) ?? []).not.toContain('levels');
    expect(ids(failed) ?? []).not.toContain('unsaved');
    // A refresh that is slow: the level ages past twice the interval while it runs.
    mocks.agentLevels.mockImplementation(never);
    vi.advanceTimersByTime(3000);
    await poll();
    vi.advanceTimersByTime(10_000);
    const slow = await poll();
    expect(level(slow)).toEqual(['guide', 'guide']);
    expect(ids(slow) ?? []).not.toContain('levels');
  });

  it('shows the level unknown once the last good is older than the bound, never before', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    await poll();
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    mocks.planningSaveFiles.mockRejectedValue(new Error('git'));
    const later = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await poll();
      await tick();
      return poll();
    };
    expect(level(await later(29_000))).toEqual(['guide', 'guide']);
    const old = await later(2000);
    expect(level(old)).toEqual([undefined, undefined]);
    expect(old.plan?.unsaved).toBeUndefined();
    expect(ids(old)).toEqual(expect.arrayContaining(['levels', 'unsaved']));
  });

  it('shows a level that never read successfully as unknown, not a default', async () => {
    const dir = root();
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    const first = await poll();
    expect(level(first)).toEqual([undefined, undefined]);
    expect(level(await poll())).toEqual([undefined, undefined]);
  });

  it('answers without the level, not an error, when an uncached read of it fails', async () => {
    const dir = root();
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    const state = await studioState(dir, options(dir), async () => [])();
    expect(level(state)).toEqual([undefined, undefined]);
    expect(state.plan?.unsaved).toEqual(['local.md']);
  });

  it('keeps one viewer key steady without touching another', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    const lined = { level: true } as never;
    expect(level(await poll(lined))).toEqual(['guide', 'guide']);
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    // The other key never read the level: it stays unknown while the first one is steady.
    expect(level(await poll())).toEqual([undefined, undefined]);
    vi.advanceTimersByTime(3000);
    await poll(lined);
    await tick();
    expect(level(await poll(lined))).toEqual(['guide', 'guide']);
    expect(level(await poll())).toEqual([undefined, undefined]);
  });

  it('still shows the work, the autopilot hold and the release proof unknown at once', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    expect((await poll()).work?.autopilotMergeHeld).toBe(false);
    vi.advanceTimersByTime(3000);
    mocks.workFacts.mockRejectedValue(new Error('git'));
    mocks.readReleaseProofAsync.mockRejectedValue(new Error('git'));
    mocks.agentLevels.mockRejectedValue(new Error('git'));
    await poll();
    await tick();
    const failed = await poll();
    expect(failed.work).toBeUndefined();
    expect(failed.plan?.changes[0]?.places).toBeUndefined();
    expect(failed.release).toBeUndefined();
    expect(failed.runs['post-merge']?.state).toBe('failed');
    expect(ids(failed)).toEqual(['release', 'work']);
    expect(level(failed)).toEqual(['guide', 'guide']);
  });
});

describe('a save drops the level and the unsaved files it changed (F94 fix)', () => {
  const level = (state: StudioState) => [state.committedLevel, state.effectiveLevel];
  const lead = { committed: 'lead', effective: 'lead' };
  const later = async (ms: number) => {
    vi.advanceTimersByTime(ms);
    await tick();
  };

  it('shows the new level after a level save, never the old one as known, however slow the read', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    expect(level(await poll())).toEqual(['guide', 'guide']);
    // The read after the save answers at once: the new level, not the held one.
    mocks.agentLevels.mockResolvedValue(lead);
    factsChanged('levels');
    expect(level(await poll())).toEqual(['lead', 'lead']);
    // A read that is slow: unknown while it runs (the request waits its budget, no more), never the old.
    mocks.agentLevels.mockImplementation(never);
    factsChanged('levels');
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    const slow = poll();
    await vi.advanceTimersByTimeAsync(2000);
    const served = await slow;
    expect(level(served)).toEqual([undefined, undefined]);
    // The same poll again (no new waiting) is still unknown, still not the old level.
    expect(level(await poll())).toEqual([undefined, undefined]);
  });

  it('drops a read that began before the save: its old answer is never shown', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    await poll();
    let finishOld: (value: unknown) => void = () => {};
    mocks.agentLevels.mockImplementationOnce(() => new Promise((done) => (finishOld = done)));
    vi.advanceTimersByTime(3500);
    await poll();
    mocks.agentLevels.mockResolvedValue(lead);
    factsChanged('levels');
    const fresh = await poll();
    expect(level(fresh)).toEqual(['lead', 'lead']);
    finishOld({ committed: 'guide', effective: 'guide' });
    await later(10);
    expect(level(await poll())).toEqual(['lead', 'lead']);
  });

  it('drops the unsaved files after a save: not the old list as known', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    expect((await poll()).plan?.unsaved).toEqual(['local.md']);
    mocks.planningSaveFiles.mockResolvedValue([]);
    factsChanged('unsaved');
    const saved = await poll();
    expect(saved.plan?.unsaved).toEqual([]);
    // Slow: the old list is never shown; the plan has no unsaved list (unknown) while it reads.
    mocks.planningSaveFiles.mockImplementation(never);
    factsChanged('unsaved');
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
    const slow = poll();
    await vi.advanceTimersByTimeAsync(2000);
    expect((await slow).plan?.unsaved).toBeUndefined();
  });

  it('drops them in the cache of every viewer and leaves the other facts alone', async () => {
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    await Promise.all([poll(viewer('ann')), poll(viewer('bob'))]);
    mocks.planningSaveFiles.mockImplementation(async (_root: string, who?: { name: string }) => [
      `new-${who?.name}.md`,
    ]);
    factsChanged('unsaved');
    const [ann, bob] = await Promise.all([poll(viewer('ann')), poll(viewer('bob'))]);
    expect(ann.plan?.unsaved).toEqual(['new-ann.md']);
    expect(bob.plan?.unsaved).toEqual(['new-bob.md']);
    // An unsaved change does not touch the level or the work: one read of each, still known.
    expect(ann.effectiveLevel).toBe('guide');
    expect(ann.work).toEqual(work);
    expect(mocks.agentLevels).toHaveBeenCalledTimes(1);
    expect(mocks.workFacts).toHaveBeenCalledTimes(1);
  });

  it('reads the level again past the shared read made a moment before the save', async () => {
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    await poll(viewer('ann'));
    mocks.agentLevels.mockResolvedValue(lead);
    factsChanged('levels');
    // A viewer who never read it joins no old shared read (the first one is inside its TTL).
    expect(level(await poll(viewer('bob')))).toEqual(['lead', 'lead']);
  });

  it('keeps ages on a monotonic clock: a wall clock set back does not stop the refreshes', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const dir = root();
    const poll = studioState(dir, options(dir), async () => [], undefined, true);
    await poll();
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(3500);
    mocks.agentLevels.mockResolvedValue(lead);
    await poll();
    await tick();
    expect(level(await poll())).toEqual(['lead', 'lead']);
    expect(mocks.agentLevels).toHaveBeenCalledTimes(2);
  });
});

describe('the cached merge facts', () => {
  const state = { product: { name: 'Fixture', branch: 'main' }, work } as unknown as StudioState;
  const waiting = {
    change: 'C-001',
    head: commit,
    kind: 'waiting' as const,
    at: '2026-11-25T10:00:00.000Z',
    detail: 'since',
  };
  const request = {
    req: {},
    params: {},
    body: async () => ({}),
    identity: { viewer: { own: true, rights: 'all' } },
  } as unknown as UiRequest;
  const get = (dir: string) => {
    const routes = studioRoutes(dir, async () => state, true);
    const route = routes.find((entry) => entry.path === '/api/studio' && entry.method === 'GET');
    return async () => (await route?.handle(request))?.body as StudioState;
  };

  it('answers merges unknown, never quiet, while the first read is slow, then the read', async () => {
    const dir = root();
    execFileSync('git', ['init', '-q'], { cwd: dir });
    await primeRecordLocation(dir);
    let finish: (state: StudioState) => void = () => {};
    mocks.mergeStudio.mockImplementation(() => new Promise((done) => (finish = done)));
    vi.useFakeTimers();
    const read = get(dir);
    const first = read();
    await vi.advanceTimersByTimeAsync(2000);
    // Quiet work would show Merge enabled for a change that waits on the host.
    expect((await first).work).toBeUndefined();
    finish({ ...state, work: { ...work, merges: [waiting] } } as StudioState);
    await vi.advanceTimersByTimeAsync(10);
    expect((await read()).work?.merges).toEqual([waiting]);
  });

  it('answers merges unknown when a later read fails, and without a known record place', async () => {
    const dir = root();
    execFileSync('git', ['init', '-q'], { cwd: dir });
    await primeRecordLocation(dir);
    vi.useFakeTimers();
    const read = get(dir);
    mocks.mergeStudio.mockResolvedValue({ ...state, work: { ...work, merges: [waiting] } });
    expect((await read()).work?.merges).toEqual([waiting]);
    // After the TTL the last answer is served while one read starts; it fails: not the old answer again.
    mocks.mergeStudio.mockRejectedValue(new Error('git'));
    await vi.advanceTimersByTimeAsync(3500);
    expect((await read()).work?.merges).toEqual([waiting]);
    await vi.advanceTimersByTimeAsync(10);
    expect((await read()).work).toBeUndefined();
    // A place not read yet starts no Git on the request: the merge read is not even tried.
    mocks.mergeStudio.mockClear();
    expect((await get(root())()).work).toBeUndefined();
    expect(mocks.mergeStudio).not.toHaveBeenCalled();
  });
});
