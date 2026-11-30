import { autoChoiceSchema, revertCommand } from '@buffcore/contracts/workbench';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { defaultMergeTools } from './commands/change-merge.ts';
import { finishAutopilot } from './commands/ui/autopilot.ts';
import { readAutoChoices } from './commands/ui/autopilot-records.ts';
import { ChatStore } from './commands/ui/chat/store.ts';
import type { HostMerge } from './commands/ui/merge-authority.ts';
import { clearProducts, commit, git, put } from './test/autopilot-fixture.ts';
import { fixtureHost, mergeFixture } from './test/merge-authority-fixture.ts';

afterAll(clearProducts);
afterEach(() => vi.restoreAllMocks());
const sha = 'a'.repeat(40);
const other = 'b'.repeat(40);
const fastForward =
  (root: string): HostMerge =>
  (input) =>
    input.publish(() => {
      git(root, 'merge', '--ff-only', input.head);
      return { status: 'merged', head: input.head, receipt: 'fast-forwarded' };
    });

describe('the revert command of a host merge', { timeout: 30000 }, () => {
  it.each([
    ['a merge commit', 0, 'merge'],
    ['one fast-forwarded commit', 0, 'one'],
    ['three fast-forwarded commits', 2, 'range'],
  ] as const)('saves a valid command for %s', async (_name, more, shape) => {
    const f = mergeFixture();
    for (let n = 0; n < more; n++) {
      put(f.tree, `more-${n}.txt`, `more ${n}`);
      commit(f.tree);
    }
    const head = git(f.tree, 'rev-parse', 'HEAD');
    vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
    const store = new ChatStore(f.root);
    const chat = store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
    await finishAutopilot(
      f.root,
      {
        chat,
        person: f.person(shape === 'merge' ? fixtureHost(f.root) : fastForward(f.root)),
        contained: false,
        tree: f.tree,
        stopped: false,
        fallback: false,
        images: [],
      },
      store,
    );
    const main = git(f.root, 'rev-parse', 'main');
    const expected = {
      merge: `git revert -m 1 ${main}`,
      one: `git revert ${head}`,
      range: `git revert ${f.base}..${head}`,
    }[shape];
    if (shape !== 'merge') expect(main).toBe(head);
    expect(readAutoChoices(f.root)).toMatchObject([
      { step: 'merge', commit: main, revert: expected },
    ]);
  });
  it('builds the choice pattern from the same function, and still refuses malformed commands', () => {
    const choice = (revert: string) => ({
      step: 'merge' as const,
      agent: 'codex',
      by: 'person@example.test',
      at: '2026-11-12T10:00:00.000Z',
      commit: sha,
      change: 'C-001',
      revert,
    });
    for (const shape of [
      { commit: other, parents: 2, commits: 1 },
      { commit: sha, parents: 2, commits: 3, merges: 1, second: other },
      { commit: sha, parents: 1, commits: 1 },
      { commit: sha, parents: 1, commits: 4 },
    ])
      expect(
        autoChoiceSchema.safeParse(choice(revertCommand(other, sha, shape) as string)).success,
      ).toBe(true);
    for (const bad of [
      `git revert -m 3 ${sha}`,
      `git revert ${other}&&${sha}`,
      `git revert ${other}; ${sha}`,
      `git revert ${other}||${sha}`,
      `git revert ${other} | ${sha}`,
      `git revert ${other}\`${sha}\``,
      `git revert ${other}$(${sha})`,
      `git revert ${other}xx${sha}`,
      `git revert ${sha} && rm -rf .`,
      `git revert ${sha}..`,
      `git revert ${other}...${sha}`,
      `git revert -m 1 ${sha}\n`,
      `git revert ${'a'.repeat(39)}`,
      `git reset --hard ${sha}`,
    ])
      expect(autoChoiceSchema.safeParse(choice(bad)).success, bad).toBe(false);
    expect(autoChoiceSchema.safeParse({ ...choice(''), revert: undefined }).success).toBe(false);
  });
  describe('a head the studio caught up with main', () => {
    /** The studio's catch-up merged main into the branch, so the head has two parents. */
    async function caughtUp(more: boolean) {
      const f = mergeFixture();
      put(f.root, 'main-only.txt', 'main\n');
      const later = commit(f.root);
      git(f.tree, 'merge', '--no-edit', 'main');
      if (more) {
        put(f.tree, 'after.txt', 'after the catch-up\n');
        commit(f.tree);
      }
      const head = git(f.tree, 'rev-parse', 'HEAD');
      vi.spyOn(defaultMergeTools, 'check').mockImplementation(f.check);
      const store = new ChatStore(f.root);
      const chat = store.create({ page: 'work', work: 'coding', change: 'C-001' }, 'codex');
      await finishAutopilot(
        f.root,
        {
          chat,
          person: f.person(fastForward(f.root)),
          contained: false,
          tree: f.tree,
          stopped: false,
          fallback: false,
          images: [],
        },
        store,
      );
      return { f, head, later, chat };
    }
    it('saves -m 2 for the fast-forwarded head, and running it keeps what main did', async () => {
      const { f, head, later } = await caughtUp(false);
      expect(git(f.root, 'rev-parse', 'main')).toBe(head);
      const [choice] = readAutoChoices(f.root) ?? [];
      expect(choice?.revert).toBe(`git revert -m 2 ${head}`);
      git(f.root, 'revert', '--no-edit', '-m', '2', head);
      expect(git(f.root, 'ls-files')).toContain('main-only.txt');
      expect(git(f.root, 'ls-files')).not.toContain('feature.txt');
      expect(git(f.root, 'log', '--format=%H', `${later}..main`)).not.toBe('');
    });
    it('saves no command when the range holds a merge it cannot walk, and asks the person', async () => {
      const { f, chat } = await caughtUp(true);
      expect(readAutoChoices(f.root)).toEqual([]);
      expect(chat.messages.map((message) => message.text).join()).toMatch(
        /C-001 is on main.*no safe command/,
      );
    });
  });
});
