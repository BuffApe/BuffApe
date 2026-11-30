import type { IncomingMessage } from 'node:http';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { ensureWorktree } from './commands/ui/chat/worktree.ts';
import { mergeRoutes } from './commands/ui/merge-route.ts';
import { clearProducts, commit, git, product, put } from './test/autopilot-fixture.ts';

async function divergent() {
  const root = product('guide');
  put(root, 'plan/changes/C-001-notes.md', '# Notes\n');
  commit(root);
  const tree = await ensureWorktree(root, 'C-001');
  put(tree, 'feature.txt', 'change work\n');
  commit(tree);
  put(root, 'main.txt', 'main work\n');
  const main = commit(root);
  return { root, tree, main };
}

afterEach(() => vi.unstubAllEnvs());
afterAll(clearProducts);

it.each([false, true])(
  'the Catch up button binds both Git identities (hosted: %s)',
  async (hosted) => {
    const { root, tree, main } = await divergent();
    for (const key of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) vi.stubEnv(key, 'Inherited Agent');
    for (const key of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL'])
      vi.stubEnv(key, 'agent@example.test');
    const route = mergeRoutes(root).find((entry) => entry.path === '/api/worktree');
    if (!route) throw new Error('Missing worktree route');
    const result = await route.handle({
      body: async () => ({ change: 'C-001', action: 'catch-up' }),
      req: { headers: {} } as IncomingMessage,
      params: {},
      hosted,
      identity: {
        viewer: {
          name: 'Hosted Sender',
          email: 'sender@example.test',
          role: 'owner',
          rights: 'all',
        },
      },
    });
    expect(result.status).toBe(200);
    expect(git(tree, 'show', '-s', '--format=%P', 'HEAD').split(' ')).toHaveLength(2);
    const identity = hosted
      ? 'Hosted Sender <sender@example.test>'
      : 'Person <person@example.test>';
    expect(git(tree, 'log', '-1', '--format=%an <%ae>|%cn <%ce>')).toBe(`${identity}|${identity}`);
    expect(git(root, 'rev-parse', 'main')).toBe(main);
  },
);
