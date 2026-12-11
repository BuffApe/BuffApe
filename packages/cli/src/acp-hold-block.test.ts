import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { blockAuthority, heldMainMove } from './commands/ui/chat/acp-hold.ts';
import { openAcpTurn, studioRepo } from './commands/ui/chat/acp-launch.ts';
import { t } from './commands/ui/chat/prompt.ts';
import { product, setUp, tearDown } from './test/acp-engine-fixture.ts';

const checked = vi.hoisted(() => ({ done: () => {} }));
vi.mock('./commands/agents-verified.ts', async (original) => {
  const actual = await original<typeof import('./commands/agents-verified.ts')>();
  return {
    ...actual,
    verifiedAuthority: async (...args: Parameters<typeof actual.verifiedAuthority>) => {
      const authority = await actual.verifiedAuthority(...args);
      checked.done();
      return authority;
    },
  };
});

beforeAll(setUp);
afterAll(tearDown);

it('refuses a turn whose repository is blocked while it waits to hold main', {
  timeout: 30_000,
}, async () => {
  const root = await product();
  const repo = await studioRepo(root);
  if (!repo) throw new Error('no repository');
  let release = () => {};
  const moved = heldMainMove(repo.gitDir, () => new Promise<void>((done) => (release = done)));
  const verified = new Promise<void>((done) => (checked.done = done));
  const turn = { chat: { agent: 'copilot', work: 'design', messages: [] }, tree: root };
  const opening = openAcpTurn({ ...turn, contained: false } as never, root, repo, () => {});
  opening.catch(() => {});
  await verified; // past the first look at the block, waiting for the merge to end
  blockAuthority(root);
  release();
  await moved;
  await expect(opening).rejects.toThrow(t('chat.checkUnfinished'));
  // The hold was let go: a merge into main runs.
  expect(await heldMainMove(repo.gitDir, async () => 'merged')).toBe('merged');
});
