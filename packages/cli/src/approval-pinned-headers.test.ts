import { afterEach, expect, it, vi } from 'vitest';
import { mergeApprovalHolds } from './commands/prototype/merge-approval.ts';
import { chatErrorMessage } from './commands/ui/chat/prompt.ts';
import { openWorktree, prototypeApprovalOnMain } from './commands/ui/chat/worktree.ts';
import { boundaryFixture, viewer } from './test/approval-boundary-fixture.ts';
import { brief, cleanup, commit, fixture, git, put } from './test/milestone-fixture.ts';
import { message } from './test/milestone-refusal-fixture.ts';

// These build Git fixtures with pinned trees; the default 5 s is too short under a loaded run.
vi.setConfig({ testTimeout: 30_000 });

afterEach(cleanup);
it.each([
  ['merge', 'main'],
  ['merge', 'checkout'],
  ['main comparison', 'main'],
  ['main comparison', 'checkout'],
])('%s refuses a key in %s, for root and nested products', async (reader, where) => {
  for (const prefix of ['', 'products/shop']) {
    const base = prefix ? fixture([], prefix) : undefined;
    const f = boundaryFixture();
    // A separate nested fixture checks Git's full-name paths, without traversing other plan blobs.
    const root = base?.root ?? f.root;
    if (base) {
      put(root, 'plan/changes/C-001-notes.md', brief('C-001', 'First'));
      put(root, 'prototype/versions/C-001.json', JSON.stringify(f.records[0]));
      commit(root);
    }
    put(root, 'plan/changes/C-001-notes.md', brief('C-001', where === 'main' ? 'M-001' : 'First'));
    const ref = where === 'main' ? commit(root) : git(root, 'rev-parse', 'HEAD');
    put(
      root,
      'plan/changes/C-001-notes.md',
      brief('C-001', where === 'checkout' ? 'M-001' : 'First'),
    );
    const main = { ref, git: async (cwd: string, args: string[]) => git(cwd, ...args) };
    if (reader === 'merge') {
      for (const rule of [undefined, { kind: 'one' as const, of: [viewer.email] }])
        await expect(mergeApprovalHolds(rule, root, 'C-001', main)).rejects.toThrow(message);
    } else {
      await expect(prototypeApprovalOnMain(root, 'C-001')).rejects.toThrow(message);
      const error = await openWorktree(root, 'C-001', new AbortController().signal, {
        worktree: async () => {
          await prototypeApprovalOnMain(root, 'C-001');
          return root;
        },
      }).catch((error: unknown) => error);
      expect(chatErrorMessage(error)).toBe(message);
    }
  }
});
