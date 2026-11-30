import { realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import * as git from './commands/safe-git.ts';
import { prototypeSnapshotRoute } from './commands/ui/prototype-snapshot.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { Runner } from './commands/ui/runner.ts';
import { Stack } from './commands/ui/stack.ts';
import { studioRoutes } from './commands/ui/studio-routes.ts';

afterEach(() => vi.restoreAllMocks());

it('answers the studio while the Prototype status is waiting for Git', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ape-snapshot-read-'));
  const checkout = realpathSync.native(root);
  const commit = '7'.repeat(40);
  let finishStatus: (status: string) => void = () => {};
  const status = new Promise<string>((done) => {
    finishStatus = done;
  });
  let reachedStatus: () => void = () => {};
  const startedStatus = new Promise<void>((done) => {
    reachedStatus = done;
  });
  const readGit = vi.spyOn(git, 'hostGit').mockImplementation(async (_cwd, [command, arg]) => {
    if (command === 'worktree')
      return `worktree ${checkout}\0HEAD ${commit}\0branch refs/heads/change/C-001\0\0`;
    if (arg === '--show-toplevel') return checkout;
    if (arg === '--show-prefix') return '';
    if (arg === '--verify') return commit;
    if (command === 'status') {
      reachedStatus();
      return status;
    }
    throw new Error(`Unexpected Git command ${command}`);
  });
  const sync = vi.spyOn(git, 'hostGitBytes');
  const stack = new Stack(root, { app: '', admin: '', api: '' });
  const request = { body: async () => ({ action: 'read', change: 'C-001' }) } as UiRequest;
  const prototype = prototypeSnapshotRoute({ stack, runner: new Runner(root) });
  const studio = studioRoutes(
    root,
    async () => ({
      product: { name: 'Fixture', branch: 'change/C-001' },
      agents: { file: null, found: [] },
      stack: stack.info(),
      runs: {},
      seeds: [],
    }),
    true,
  ).find((route) => route.path === '/api/studio');
  try {
    const pending = Promise.resolve(prototype.handle(request));
    try {
      await Promise.race([
        startedStatus,
        pending.then(() => {
          throw new Error('Prototype answered before starting the asynchronous status read');
        }),
      ]);
      expect(readGit).toHaveBeenCalledWith(
        checkout,
        [
          'status',
          '--porcelain=v1',
          '--untracked-files=all',
          '--',
          ':/',
          ':(top,exclude)prototype/snapshots',
        ],
        expect.objectContaining({ timeout: expect.any(Number), env: git.localGitEnv }),
      );
      expect(sync).not.toHaveBeenCalled();
      expect(await studio?.handle(request)).toMatchObject({
        status: 200,
        body: { product: { name: 'Fixture' } },
      });
    } finally {
      finishStatus(' M design/theme.ts');
      await pending;
    }
    expect(await pending).toMatchObject({
      status: 200,
      body: {
        status: 'idle',
        source: { change: 'C-001', checkout, commit, dirty: true },
        linked: true,
        here: true,
      },
    });
    expect(readGit.mock.calls.filter(([, [command]]) => command === 'worktree')).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 120_000);
