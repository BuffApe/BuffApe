import { existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mergeApprovalHolds } from './commands/prototype/merge-approval.ts';
import { MilestoneVersionsPending } from './commands/prototype/milestone-key.ts';
import { readVersions } from './commands/prototype/versions.ts';
import { ensureWorktree, prototypeApprovalOnMain } from './commands/ui/chat/worktree.ts';
import { boundaryFixture, viewer } from './test/approval-boundary-fixture.ts';
import { blob, brief, cleanup, commit, fixture, git, put } from './test/milestone-fixture.ts';
import { message } from './test/milestone-refusal-fixture.ts';

// These build Git fixtures with pinned trees; the default 5 s is too short under a loaded run.
vi.setConfig({ testTimeout: 30_000 });

afterEach(cleanup);
function product(prefix: string) {
  const f = boundaryFixture();
  if (!prefix) return f;
  const { root } = fixture([], prefix);
  put(root, 'plan/changes/C-001-notes.md', brief('C-001', 'First'));
  put(root, 'prototype/versions/C-001.json', JSON.stringify(f.records[0]));
  const ref = commit(root);
  return { ...f, root, ref, main: { ...f.main, ref } };
}
function trackedLink(root: string, prefix: string, name: string) {
  const target = blob(root, '../legacy-source.txt');
  const path = `${prefix ? `${prefix}/` : ''}plan/changes/${name}`;
  git(root, 'update-index', '--add', '--cacheinfo', `120000,${target},${path}`);
  // Commit the index directly: no OS symlink or checkout of the tracked link is needed.
  git(root, 'commit', '-qm', 'tracked symlink');
  return git(root, 'rev-parse', 'HEAD');
}
const rule = { kind: 'one' as const, of: [viewer.email] };
describe.each(['', 'products/shop.v2'])('pinned change files in product %s', (prefix) => {
  it.each(['merge', 'worktree'])(
    '%s refuses a matching tracked symlink without reading its target',
    async (door) => {
      const f = product(prefix);
      put(f.root, 'plan/legacy-source.txt', brief('C-001', 'First'));
      commit(f.root);
      const ref = trackedLink(f.root, prefix, 'C-001-x.md');
      const reads: string[][] = [];
      const main = {
        ref,
        git: async (cwd: string, args: string[]) => {
          reads.push(args);
          return git(cwd, ...args);
        },
      };
      const error = await (door === 'merge'
        ? mergeApprovalHolds(rule, f.root, 'C-001', main)
        : ensureWorktree(f.root, 'C-001', async () => {})
      ).catch((error: unknown) => error);
      expect(error).toBeInstanceOf(MilestoneVersionsPending);
      expect((error as Error).message).toBe(message);
      expect(
        reads.filter(
          (args) =>
            args[0] === 'show' && /\/(?:C-001-x\.md|legacy-source\.txt)$/.test(args[1] ?? ''),
        ),
      ).toEqual([]);
      expect(existsSync(join(f.root, '.ape/worktrees/C-001'))).toBe(false);
      expect(git(f.root, 'rev-parse', 'main')).toBe(ref);
    },
  );
  it('ignores a tracked symlink whose name belongs to another change, through both doors', async () => {
    const f = product(prefix);
    const ref = trackedLink(f.root, prefix, 'C-002-x.md');
    await expect(mergeApprovalHolds(rule, f.root, 'C-001', { ...f.main, ref })).resolves.toBe(true);
    await expect(prototypeApprovalOnMain(f.root, 'C-001')).resolves.toBe(true);
  });
  it.each(['merge', 'worktree'])(
    '%s ignores keyed headers below the direct change directory',
    async (door) => {
      const f = product(prefix);
      for (const path of [
        'archive/plan/changes/C-001-old.md',
        'archive/C-001-old.md',
        'C-001-directory.md/C-001-nested.md',
      ])
        put(f.root, `plan/changes/${path}`, brief('C-001', 'M-001'));
      const ref = commit(f.root);
      await expect(
        door === 'merge'
          ? mergeApprovalHolds(rule, f.root, 'C-001', { ...f.main, ref })
          : prototypeApprovalOnMain(f.root, 'C-001'),
      ).resolves.toBe(true);
    },
  );
  it('live reads also ignore keyed headers below the direct change directory', () => {
    const f = product(prefix);
    put(f.root, 'plan/changes/archive/plan/changes/C-001-old.md', brief('C-001', 'M-001'));
    put(f.root, 'plan/changes/C-001-directory.md/C-001-nested.md', brief('C-001', 'M-001'));
    expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
  });
});
for (const milestone of ['M-001', 'First'])
  it(`live follows a readable symlink with header ${milestone}`, (context) => {
    const f = boundaryFixture();
    put(f.root, 'plan/linked-source.txt', brief('C-001', milestone));
    try {
      symlinkSync('../linked-source.txt', join(f.root, 'plan/changes/C-001-linked.md'));
    } catch (error) {
      return context.skip(
        `OS cannot create a file symlink: ${(error as NodeJS.ErrnoException).code}`,
      );
    }
    if (milestone === 'M-001') expect(() => readVersions(f.root, 'C-001')).toThrow(message);
    else expect(readVersions(f.root, 'C-001')).toEqual(f.records[0]);
  });
