import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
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

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

// A Git that does not answer (a 2 s timeout, a failed spawn) in the reads that derive the studio.
const git = vi.hoisted(() => ({ failing: undefined as undefined | 'timeout' | 'spawn' }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const util = await import('node:util');
  const execute = util.promisify(actual.execFile);
  const execFile = vi.fn(actual.execFile);
  Object.defineProperty(execFile, util.promisify.custom, {
    value: (...args: Parameters<typeof execute>) =>
      git.failing && args[0] === 'git'
        ? Promise.reject(
            git.failing === 'timeout'
              ? Object.assign(new Error('timed out'), { killed: true, code: null })
              : Object.assign(new Error('spawn git UNKNOWN'), { code: 'UNKNOWN' }),
          )
        : execute(...args),
  });
  return { ...actual, execFile };
});

afterAll(clearProducts);
afterEach(() => {
  git.failing = undefined;
  vi.restoreAllMocks();
});

async function click(root: string, merge: HostMerge) {
  const route = mergeRoutes(root)[0];
  assert(route);
  return route.handle({
    req: { headers: {} } as IncomingMessage,
    params: {},
    body: async () => ({ change: 'C-001' }),
    hosted: true,
    identity: { viewer: mergeViewer },
    merge,
  } as UiRequest);
}

it.each(['timeout', 'spawn'] as const)(
  'a read whose Git fails (%s) while a wait is on file is unknown, never Merge offered',
  async (failure) => {
    const f = mergeFixture();
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const host = vi.fn<HostMerge>(async () => ({ status: 'pending' }));
    await click(f.root, host);
    const read = { ...studioRead(), merge: host };
    expect((await mergeStudio(f.root, emptyStudio(), read)).work?.merges).toMatchObject([
      { change: 'C-001', kind: 'waiting' },
    ]);
    git.failing = failure;
    expect((await mergeStudio(f.root, emptyStudio(), read)).work).toBeUndefined();
    // The next read that Git answers shows the wait again.
    git.failing = undefined;
    expect((await mergeStudio(f.root, emptyStudio(), read)).work?.merges).toMatchObject([
      { kind: 'waiting' },
    ]);
    expect(host).toHaveBeenCalledOnce();
  },
);

it('a read whose Git fails while an outcome is on file is unknown too', async () => {
  const f = mergeFixture();
  vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
  const host = vi.fn<HostMerge>(async () => ({ status: 'not_merged', code: 'queue.refused' }));
  expect(await click(f.root, host)).toMatchObject({ status: 409 });
  const read = { ...studioRead(true), merge: host };
  expect((await mergeStudio(f.root, emptyStudio(), read)).work?.merges).toMatchObject([
    { kind: 'refused' },
  ]);
  git.failing = 'timeout';
  expect((await mergeStudio(f.root, emptyStudio(), read)).work).toBeUndefined();
  git.failing = undefined;
  expect((await mergeStudio(f.root, emptyStudio(), read)).work?.merges).toMatchObject([
    { kind: 'refused' },
  ]);
});

it('an ordinary change with nothing on file is not made unknown by a failing Git', async () => {
  const f = mergeFixture();
  git.failing = 'timeout';
  const read = { ...studioRead(), merge: vi.fn<HostMerge>() };
  const state = emptyStudio();
  expect(await mergeStudio(f.root, state, read)).toEqual(state);
});
