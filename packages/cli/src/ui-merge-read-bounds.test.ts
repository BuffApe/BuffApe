import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { mergeOne } from './commands/change-merge.ts';
import { hostGitArgs } from './commands/safe-git.ts';
import { readRecord } from './commands/ui/autopilot-records.ts';
import { mergeContext } from './commands/ui/merge-authority.ts';
import { delegatedTools } from './commands/ui/merge-delegation.ts';
import { mergePreview } from './commands/ui/merge-preview.ts';
import { clearProducts } from './test/autopilot-fixture.ts';
import { mergeFixture } from './test/merge-authority-fixture.ts';

const calls = vi.hoisted(() => ({ async: vi.fn(), sync: vi.fn() }));
vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof import('node:child_process')>();
  const util = await import('node:util');
  const execute = util.promisify(actual.execFile);
  const execFile = vi.fn(actual.execFile);
  Object.defineProperty(execFile, util.promisify.custom, {
    value: (...args: Parameters<typeof execute>) => {
      calls.async(...args);
      return execute(...args);
    },
  });
  return {
    ...actual,
    execFile,
    execFileSync: (...args: Parameters<typeof actual.execFileSync>) => {
      calls.sync(...args);
      return actual.execFileSync(...args);
    },
  };
});
afterAll(clearProducts);
afterEach(() => vi.clearAllMocks());

it('disables lazy fetch and every Git transport on every preview subprocess', async () => {
  const f = mergeFixture();
  calls.async.mockClear();
  calls.sync.mockClear();
  expect(await mergePreview(f.root, 'C-001')).toMatchObject({ filesChanged: 1 });
  const safe = hostGitArgs([]);
  const git = [...calls.async.mock.calls, ...calls.sync.mock.calls];
  expect(calls.async.mock.calls.length).toBeGreaterThan(5);
  expect(calls.sync).toHaveBeenCalledTimes(3);
  for (const [program, args, options] of git) {
    expect(program).toBe('git');
    expect(args.slice(0, safe.length)).toEqual(safe);
    expect(options.env).toMatchObject({ GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' });
  }
});

it('reuses the record location without repeating two blocking Git spawns per poll', () => {
  const f = mergeFixture();
  calls.sync.mockClear();
  expect(readRecord(f.root)?.pending).toEqual([]);
  expect(calls.sync).toHaveBeenCalledTimes(2);
  for (let n = 0; n < 12; n++) expect(readRecord(f.root)?.pending).toEqual([]);
  expect(calls.sync).toHaveBeenCalledTimes(2);
});

it('bounds measured and final-delegation Git reads and disables lazy fetch', async () => {
  const f = mergeFixture();
  calls.async.mockClear();
  const authority = mergeContext(f.person(async () => ({ status: 'pending' })));
  expect(await mergeOne(f.root, 'C-001', delegatedTools(f.root, f.tools, authority))).toMatchObject(
    { status: 'pending' },
  );
  // Every read starts with safe-git.ts's settings; the command is what follows them.
  const safe = hostGitArgs([]);
  const bounded = calls.async.mock.calls
    .filter(
      ([program, args, options]) =>
        program === 'git' &&
        options.timeout === 2000 &&
        options.env?.GIT_NO_LAZY_FETCH === '1' &&
        safe.every((arg, index) => args[index] === arg),
    )
    .map(([program, args, options]) => [program, args.slice(safe.length), options]);
  expect(
    bounded.filter(([, args]) => args.join(' ') === 'rev-parse HEAD').length,
  ).toBeGreaterThanOrEqual(4);
  expect(bounded.some(([, args]) => args[0] === 'worktree' && args[1] === 'list')).toBe(true);
  expect(
    bounded.some(([, args]) => args.join(' ') === 'rev-parse refs/heads/change/C-001-notes'),
  ).toBe(true);
}, 30000);
