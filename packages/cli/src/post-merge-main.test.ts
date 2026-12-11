import { afterEach, describe, expect, it, vi } from 'vitest';
import { commandFor, resultOf } from './commands/ui/commands.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { checkAfterMerge, postMergeRun } from './commands/ui/post-merge.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { createUiServer, listenLocal } from './commands/ui/server.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import { Stack } from './commands/ui/stack.ts';
import {
  child,
  clearProducts,
  commit,
  done,
  git,
  product,
  put,
  sentinel,
  snapshot,
} from './test/change-environment-fixture.ts';
import { diagnosticRun } from './test/snapshot-diagnostics.ts';
import { SnapshotRunner as Runner } from './test/snapshot-runner.ts';

afterEach(() => {
  vi.restoreAllMocks();
  clearProducts();
});

describe('snapshots after merging', () => {
  it.each([false, true])(
    'runs on main after the person merges; snapshot passes = %s',
    async (passes) => {
      const { root, tree } = product(true);
      const snapshotChild = child();
      const starts = vi.fn(() => snapshotChild);
      const runner = new Runner(root, starts);
      const server = createUiServer({
        token: 'fixture',
        product: 'Fixture',
        runner,
        stack: new Stack(root, { app: '', admin: '', api: '' }),
        script: async () => '',
        plan: () => ({ changes: [], seeds: [], prototypeHome: false }),
      });
      await listenLocal(server, 0);
      try {
        const route = mergeRoutes(root).find((route) => route.path === '/api/merge');
        const pending = route?.handle({ body: async () => ({ change: 'C-001' }) } as UiRequest);
        // A hosted four-core runner's first merge here took over 25 s to start the snapshot.
        await vi.waitFor(() => expect(starts).toHaveBeenCalledOnce(), { timeout: 60_000 });
        const mergeCommit = git(root, 'rev-parse', 'HEAD');
        expect(git(root, 'rev-parse', 'HEAD^2')).toBe(git(tree, 'rev-parse', 'HEAD'));
        expect(starts.mock.calls[0]).toMatchObject([
          {
            args: ['pnpm ape prototype snapshot --json'],
            json: true,
            environment: { FU28_SECRET: sentinel },
          },
          root,
        ]);
        snapshotChild.stderr?.emit('data', sentinel.slice(0, 10));
        snapshotChild.stderr?.emit('data', sentinel.slice(10));
        expect(JSON.stringify(runner.all())).not.toContain(sentinel.slice(0, 10));
        done(
          snapshotChild,
          {
            ...snapshot,
            ok: passes,
            problems: passes ? [] : [{ scene: 'welcome', detail: `Text is cut off ${sentinel}` }],
          },
          passes ? 0 : 1,
        );
        const answer = await pending;
        expect(answer).toMatchObject({
          status: passes ? 200 : 409,
          body: { ok: passes, commit: mergeCommit },
        });
        if (!passes) expect(JSON.stringify(answer)).toContain('Fix or revert the change');
        if (!passes) expect(JSON.stringify(answer)).toContain('prototype/scenes.ts:1');
        expect(JSON.stringify(answer)).not.toContain(sentinel);
        expect((await postMergeRun(root, runner.all()))?.state).toBe(passes ? 'passed' : 'failed');
        expect(JSON.stringify(runner.all())).not.toContain(sentinel);
        put(root, 'later.txt', 'later');
        commit(root);
        expect((await postMergeRun(root, runner.all()))?.state).toBe('failed');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
    120_000,
  );

  it('refuses an absent snapshot runner and a moved main, and preserves pre-merge failures', async () => {
    const { root } = product(true);
    const commitId = git(root, 'rev-parse', 'HEAD');
    const result = await checkAfterMerge(root, { ok: true, commit: commitId });
    expect(mergeView(result)).toMatchObject({
      ok: false,
      reason: 'checks',
      detail: expect.stringContaining(commitId),
    });
    const moved = vi.fn(async () => {
      put(root, 'later.txt', 'later');
      commit(root);
      return diagnosticRun({ state: 'passed' });
    });
    expect(await checkAfterMerge(root, { ok: true, commit: commitId }, moved)).toMatchObject({
      ok: false,
    });
    const held = { ok: false as const, reason: 'checks' as const, detail: 'before' };
    expect(await checkAfterMerge(root, held, moved)).toBe(held);
    expect(moved).toHaveBeenCalledOnce();
  });

  it('rejects partial and remade snapshots even with exit zero', () => {
    for (const json of [
      { ...snapshot, scene: 'welcome' },
      { ...snapshot, remade: true },
      { ok: true },
      { ...snapshot, ok: false },
    ]) {
      expect(resultOf('post-merge:abc', 0, JSON.stringify(json)).state).toBe('failed');
    }
    expect(commandFor('snapshot', { seeds: [], changes: [] })?.args).toEqual([
      'prototype',
      'snapshot',
      '--scene-timeout',
      '120',
      '--own-first',
      '--json',
    ]);
  });
});
