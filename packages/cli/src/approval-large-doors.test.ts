import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import * as merges from './commands/change-merge.ts';
import { catchUpOne } from './commands/ui/catch-up.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import type { UiRequest } from './commands/ui/routes.ts';
import { boundaryFixture, viewer } from './test/approval-boundary-fixture.ts';
import { automaticMerge } from './test/autopilot-fixture.ts';
import { brief, cleanup, commit, git, put } from './test/milestone-fixture.ts';

// These build a Git fixture with a multi-MiB record; the default 5 s is too short under a loaded run.
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});
function large() {
  const f = boundaryFixture();
  put(
    f.root,
    'buffcore.config.ts',
    'export default { agents: { protected: [], hidden: [], owners: [] } };',
  );
  put(f.root, 'plan/agents.md', '---\ndefault: claude\nwork: {}\nlevel: auto\n---\n');
  const text =
    brief('C-001', 'First').replace('[pnpm test]', '[node --eval 0]') +
    'x'.repeat(5 * 1024 * 1024 + 1);
  put(f.root, 'plan/changes/C-001-notes.md', text);
  const main = commit(f.root);
  const tree = join(f.root, '.ape/worktrees/C-001');
  git(f.root, 'worktree', 'add', '-qb', 'change/C-001-notes', tree);
  put(tree, 'built.txt', 'Built');
  const head = commit(tree);
  vi.spyOn(merges.defaultMergeTools, 'check').mockImplementation(
    async (_cwd, _change, _write, measured) => {
      measured?.([{ command: 'node --eval 0', ok: true, exitCode: 0 }]);
      return true;
    },
  );
  return { ...f, tree, head, main, bytes: Buffer.byteLength(text) };
}
it.each([false, true])(
  'Autopilot forwards the large header capture limit (hosted=%s)',
  async (hosted) => {
    const f = large();
    const result = await automaticMerge(
      f.root,
      'C-001',
      { identity: { viewer }, hosted },
      () => true,
    );
    expect(result).toMatchObject({ ok: true });
    expect(git(f.root, 'merge-base', '--is-ancestor', f.head, 'main')).toBe('');
  },
);
it('the Studio merge route forwards the large header limit with local approval records', async () => {
  const f = large();
  const route = mergeRoutes(f.root).find((route) => route.path === '/api/merge');
  if (!route) throw new Error('Missing merge route');
  const answer = await route.handle({
    hosted: true,
    identity: { viewer },
    params: {},
    body: async () => ({ change: 'C-001' }),
  } as UiRequest);
  expect(answer).toMatchObject({ status: 200, body: { ok: true } });
  expect(git(f.root, 'merge-base', '--is-ancestor', f.head, 'main')).toBe('');
});
it.each([false, true])(
  'catch-up merges a large brief only into the branch (adapter read probe=%s)',
  async (probe) => {
    const f = large();
    put(f.root, 'main-only.txt', 'Main advances');
    const main = commit(f.root);
    const context = merges.context;
    // Exercise the adapter's read contract inside the real catch-up door; no Git call is replaced.
    if (probe)
      vi.spyOn(merges, 'context').mockImplementation(async (root, change, git) => {
        const text = await git(root, ['show', `${main}:plan/changes/C-001-notes.md`], f.bytes + 1);
        expect(Buffer.byteLength(text)).toBe(f.bytes);
        return context(root, change, git);
      });
    expect(await catchUpOne(f.root, 'C-001', undefined, viewer)).toMatchObject({ ok: true });
    expect(git(f.root, 'rev-parse', 'main')).toBe(main);
    expect(git(f.tree, 'merge-base', '--is-ancestor', main, 'HEAD')).toBe('');
  },
);
