import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import * as git from './commands/safe-git.ts';
import { withoutBlocking } from './commands/ui/git-replay.ts';
import { prototypeSnapshotRoute } from './commands/ui/prototype-snapshot.ts';
import { SnapshotSessions } from './commands/ui/prototype-snapshot-session.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
afterEach(() => vi.restoreAllMocks());
const request = { body: async () => ({ action: 'read', change: 'C-001' }) } as UiRequest;
const older = '7'.repeat(40);
const newer = '8'.repeat(40);
const options = (root: string) => ({
  stack: new Stack(root, { app: '', admin: '', api: '' }),
  runner: new Runner(root),
});
const routeAt = (root: string) => prototypeSnapshotRoute(options(root));
const scratch = async () => {
  const root = await mkdtemp(join(tmpdir(), 'f97-poll-'));
  return { root, checkout: realpathSync.native(root) };
};
const syncGit = () => [
  vi.spyOn(git, 'hostGitSync').mockReturnValue(''),
  vi.spyOn(git, 'hostGitBytes').mockReturnValue(Buffer.alloc(0)),
];

it('looks up the saved result of a clean main without synchronous Git', async () => {
  const { root, checkout } = await scratch();
  vi.spyOn(git, 'hostGit').mockImplementation(async (_cwd, [command, arg]) => {
    if (command === 'worktree')
      return `worktree ${checkout}\0HEAD ${older}\0branch refs/heads/main\0\0`;
    if (arg === '--show-toplevel') return checkout;
    if (arg === '--verify') return older;
    return '';
  });
  const sync = syncGit();
  try {
    expect(await routeAt(root).handle(request)).toMatchObject({
      status: 200,
      body: { status: 'idle', source: { commit: older, dirty: false } },
    });
    expect(sync.flatMap((spy) => spy.mock.calls)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps answering other requests while the poll waits on slow Git, on every path of the poll', async () => {
  const { root, checkout } = await scratch();
  const asked: string[] = [];
  vi.spyOn(git, 'hostGit').mockImplementation(async (_cwd, [command, arg, ...rest], opts) => {
    asked.push(`${command} ${rest.includes('prototype/snapshots/') ? 'unsaved' : ''}`.trim());
    expect(opts?.timeout).toBe(10_000);
    await new Promise((done) => setTimeout(done, 40));
    if (command === 'worktree')
      return `worktree ${checkout}\0HEAD ${older}\0branch refs/heads/main\0\0`;
    if (arg === '--show-toplevel') return checkout;
    if (arg === '--verify') return older;
    return '';
  });
  const sync = syncGit();
  // A finished run on main: the poll also checks the proof each time (its status, its report).
  const sessions = new SnapshotSessions(options(root));
  (sessions as unknown as { sessions: Map<string, unknown> }).sessions.set('C-001', {
    status: 'passed',
    proof: { change: 'C-001', checkout, commit: older, fingerprint: 'x' },
    result: { scenes: 1 },
  });
  let beats = 0;
  const beat = setInterval(() => beats++, 5);
  try {
    const answer = await sessions.read('C-001');
    expect(answer.body).toMatchObject({ status: 'passed', source: { commit: older } });
    expect(asked).toContain('status unsaved');
    expect(beats).toBeGreaterThanOrEqual(8);
    expect(sync.flatMap((spy) => spy.mock.calls)).toEqual([]);
  } finally {
    clearInterval(beat);
    await rm(root, { recursive: true, force: true });
  }
});

it('never reports an old commit as clean after a newer one was seen (overlapping polls)', async () => {
  const { root, checkout } = await scratch();
  let head = older;
  let entered: () => void = () => {};
  let release: (status: string) => void = () => {};
  const paused = new Promise<string>((resolve) => {
    release = resolve;
  });
  const inStatus = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const route = routeAt(root);
  vi.spyOn(git, 'hostGit').mockImplementation(async (_cwd, [command, arg]) => {
    if (command === 'worktree')
      return `worktree ${checkout}\0HEAD ${head}\0branch refs/heads/change/C-001\0\0`;
    if (arg === '--show-toplevel') return checkout;
    if (arg === '--verify') return head;
    if (command === 'status' && head === older) {
      entered();
      return paused;
    }
    return '';
  });
  const first = Promise.resolve(route.handle(request));
  try {
    await Promise.race([
      inStatus,
      first.then(() => {
        throw new Error('No async status');
      }),
    ]);
    head = newer;
    expect(await route.handle(request)).toMatchObject({
      body: { source: { commit: newer, dirty: false } },
    });
    release('');
    const late = await first;
    expect(late).not.toMatchObject({ body: { source: { commit: older } } });
    expect(late).toMatchObject({ body: { source: { commit: newer, dirty: false } } });
  } finally {
    release('');
    await first;
    await rm(root, { recursive: true, force: true });
  }
});

it('says it cannot read the source when the checkout keeps moving under the poll', async () => {
  const { root, checkout } = await scratch();
  let reads = 0;
  vi.spyOn(git, 'hostGit').mockImplementation(async (_cwd, [command, arg]) => {
    if (command === 'worktree')
      return `worktree ${checkout}\0HEAD ${older}\0branch refs/heads/change/C-001\0\0`;
    if (arg === '--show-toplevel') return checkout;
    if (arg === '--verify') return String(reads++ % 2 ? newer : older);
    return '';
  });
  try {
    expect(await routeAt(root).handle(request)).toMatchObject({
      status: 200,
      body: { status: 'unavailable', change: 'C-001' },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it.each(['detached', 'unmatched', 'no-main', 'missing-worktree', 'git-fails'])(
  'checkout matrix %s gives a main fallback or a truthful unavailable reply',
  async (scenario) => {
    const { root } = await scratch();
    const start = realpathSync.native(root);
    const main = join(start, 'main');
    await mkdir(main);
    const linked = join(start, 'missing');
    const record = (path: string, ref: string) =>
      [`worktree ${path}`, `HEAD ${older}`, ref, '', ''].join('\0');
    const initial = record(
      start,
      scenario === 'unmatched' ? 'branch refs/heads/other' : 'detached',
    );
    const list =
      initial +
      (scenario === 'no-main' ? '' : record(main, 'branch refs/heads/main')) +
      (scenario === 'missing-worktree' ? record(linked, 'branch refs/heads/change/C-001') : '');
    const asyncGit = vi.spyOn(git, 'hostGit').mockImplementation(async (_cwd, [command, arg]) => {
      if (command === 'worktree') return list;
      if (arg === '--show-toplevel') return start;
      if (arg === '--verify') return older;
      if (command === 'status' && scenario === 'git-fails') throw new Error('git probe failure');
      return '';
    });
    syncGit();
    try {
      const result = await routeAt(root).handle(request);
      if (scenario === 'detached' || scenario === 'unmatched') {
        expect(result).toMatchObject({
          status: 200,
          body: { status: 'idle', linked: false, source: { checkout: main, commit: older } },
        });
      } else {
        expect(result).toMatchObject({
          status: 200,
          body: { status: 'unavailable', change: 'C-001' },
        });
      }
      expect(asyncGit.mock.calls.every(([, , opts]) => opts?.timeout === 10_000)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('runs a synchronous-style check on fetched answers, retrying past failures the check swallows', async () => {
  const fetched: string[] = [];
  const fetch = async (_cwd: string, args: string[]) => {
    fetched.push(args.join(' '));
    if (args[0] === 'fail') throw new Error('refused');
    return Buffer.from(`answer ${args.join(' ')}`);
  };
  const result = await withoutBlocking((read) => {
    const a = read('/x', ['one']).toString();
    let b: string;
    try {
      read('/x', ['fail']);
      b = 'read';
    } catch {
      b = 'failed';
    }
    return `${a}|${b}|${read('/x', ['two']).toString()}`;
  }, fetch);
  expect(result).toBe('answer one|failed|answer two');
  // Each command is fetched once, whatever the number of rounds.
  expect([...fetched].sort()).toEqual(['fail', 'one', 'two']);
  await expect(withoutBlocking((read) => read('/x', ['fail']), fetch)).rejects.toThrow('refused');
});
