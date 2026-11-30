import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { findAncestor } from './commands/prototype/snapshot-ancestor.ts';
import * as safeGit from './commands/safe-git.ts';
import { withoutBlocking } from './commands/ui/git-replay.ts';
import { savedSnapshotResult } from './commands/ui/prototype-review.ts';
import { SnapshotSessions } from './commands/ui/prototype-snapshot-session.ts';
import { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
let root = '';
let head = '';
const run = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=x', ...args], {
    cwd: root,
    encoding: 'utf8',
  }).trim();

// A product whose committed report was taken at an older commit: A, then B adds its report, then C.
beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'f106-rounds-')));
  run('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'a\n');
  run('add', '.');
  run('commit', '-qm', 'A');
  const folder = run('rev-parse', '--short=8', 'HEAD');
  mkdirSync(join(root, 'prototype', 'snapshots', folder), { recursive: true });
  const report = {
    commit: folder,
    createdAt: '2026-01-01T00:00:00Z',
    problems: [],
    scenes: [{ key: 's1', screenshots: { light: 'x.png' } }],
    dirty: false,
    api: 'stand-in',
  };
  writeFileSync(
    join(root, 'prototype', 'snapshots', folder, 'report.json'),
    JSON.stringify(report),
  );
  run('add', '.');
  run('commit', '-qm', 'B');
  writeFileSync(join(root, 'a.txt'), 'c\n');
  run('commit', '-aqm', 'C');
  head = run('rev-parse', 'HEAD');
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** Counts the Git processes a replay starts, its rounds (idle to busy) and the most at once. */
function counting() {
  const seen = { spawns: 0, rounds: 0, most: 0, now: 0 };
  const fetch = async (cwd: string, args: string[]) => {
    if (seen.now === 0) seen.rounds++;
    seen.spawns++;
    seen.most = Math.max(seen.most, ++seen.now);
    try {
      return await safeGit.hostGitBuffer(cwd, args, { timeout: 10_000, env: safeGit.localGitEnv });
    } finally {
      seen.now--;
    }
  };
  return { seen, fetch };
}

it('finds the committed report in three rounds, not one round for each Git command, and the same answer', async () => {
  const { seen, fetch } = counting();
  const replayed = await withoutBlocking((read) => findAncestor(root, head, read), fetch);
  expect(replayed).toBeDefined();
  expect(replayed).toEqual(findAncestor(root, head));
  expect(seen.rounds).toBeLessThanOrEqual(3);
});

it('looks up the saved result in at most four rounds of at most four processes', async () => {
  const { seen, fetch } = counting();
  const replayed = await withoutBlocking(
    (read) => savedSnapshotResult(root, head, 'C-001', read),
    fetch,
  );
  expect(replayed).toEqual(savedSnapshotResult(root, head, 'C-001'));
  expect(seen.rounds).toBeLessThanOrEqual(4);
  expect(seen.spawns).toBeLessThanOrEqual(10);
  expect(seen.most).toBeLessThanOrEqual(4);
});

it('runs no replay on a poll while the checkout is unchanged, and again once HEAD moves', async () => {
  const asked: string[] = [];
  for (const name of ['hostGit', 'hostGitBuffer'] as const) {
    const real = (name === 'hostGit' ? safeGit.hostGit : safeGit.hostGitBuffer) as (
      ...args: never[]
    ) => Promise<unknown>;
    vi.spyOn(safeGit, name).mockImplementation((async (cwd: string, args: string[], o: never) => {
      asked.push(args[0] as string);
      return real(cwd as never, args as never, o);
    }) as never);
  }
  const sessions = new SnapshotSessions({
    stack: new Stack(root, { app: '', admin: '', api: '' }),
    runner: new Runner(root),
  });
  const replays = () =>
    asked.splice(0).filter((c) => ['log', 'cat-file', 'merge-base', 'diff'].includes(c));
  await sessions.read('C-001');
  expect(replays().length).toBeGreaterThan(0);
  await sessions.read('C-001');
  expect(replays()).toEqual([]);
  run('commit', '--allow-empty', '-qm', 'D');
  await sessions.read('C-001');
  expect(replays().length).toBeGreaterThan(0);
});
