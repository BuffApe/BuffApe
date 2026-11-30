import { afterEach, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { localIdentity } from './commands/ui/host.ts';
import { postMergeRun } from './commands/ui/post-merge.ts';
import { createUiServer } from './commands/ui/server.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';
import { Stack } from './commands/ui/stack.ts';
import { automaticMerge } from './test/autopilot-fixture.ts';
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
import { snapshotRunView } from './test/snapshot-diagnostics.ts';
import { SnapshotRunner } from './test/snapshot-runner.ts';

afterEach(clearProducts);

it.each([false, true])(
  'uses FU28’s isolated checker and then its main snapshot gate (passes=%s)',
  async (passes) => {
    const { root, tree } = product(true);
    put(root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n');
    put(root, 'buffcore.config.ts', 'export default { agents: { protected: [] } };');
    commit(root);
    const snapshotChild = child();
    const start = vi.fn(() => snapshotChild);
    const runner = new SnapshotRunner(root, start);
    const server = createUiServer({
      token: 'fixture',
      product: 'Fixture',
      runner,
      stack: new Stack(root, { app: '', admin: '', api: '' }),
      script: async () => '',
      plan: () => ({ changes: [], seeds: [], prototypeHome: true }),
    });
    const check = vi.fn(defaultMergeTools.check);
    try {
      const pending = automaticMerge(
        root,
        'C-001',
        { identity: localIdentity(), hosted: false },
        () => true,
        { ...defaultMergeTools, check },
      );
      await vi.waitFor(() => expect(start).toHaveBeenCalledOnce(), { timeout: 25_000 });
      expect(check).toHaveBeenCalledTimes(2);
      expect(check.mock.calls.every(([cwd]) => cwd !== root)).toBe(true);
      expect(runner.all()['change:C-001']?.state).toBe('passed');
      expect(snapshotRunView(runner.all()['change:C-001']).output).toContain('after the merge');
      expect(start.mock.calls[0]).toMatchObject([{ environment: { FU28_SECRET: sentinel } }, root]);
      const merged = git(root, 'rev-parse', 'HEAD');
      expect(git(root, 'rev-parse', 'HEAD^2')).toBe(git(tree, 'rev-parse', 'HEAD'));
      done(
        snapshotChild,
        { ...snapshot, ok: passes, problems: passes ? [] : [{ scene: 'home', detail: 'cut off' }] },
        passes ? 0 : 1,
      );
      const result = await pending;
      expect(result.ok).toBe(passes);
      if (!result.ok) expect(mergeView(result).detail).toContain('Fix or revert the change');
      expect((await postMergeRun(root, runner.all()))?.state).toBe(passes ? 'passed' : 'failed');
      expect(JSON.stringify(runner.all())).not.toContain(sentinel);
      expect(git(root, 'rev-parse', 'HEAD')).toBe(merged);
      expect(git(tree, 'status', '--porcelain')).toBe('');
    } finally {
      server.emit('close');
    }
  },
  45_000,
);
