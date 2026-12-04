import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { workFacts } from './commands/ui/worktrees.ts';
import { worktreesAnswer } from './commands/worktrees-command.ts';
import { clearRepos, commit, git, repo, write } from './test/worktree-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
afterEach(clearRepos);
const TOP = join(import.meta.dirname, '..', '..', '..');
const SKILL = join(TOP, '.claude', 'skills', 'coordinate', 'SKILL.md');

// The coordinate skill is this repository's own way of working and isn't in the
// published source, so the published tree skips this test.
it.skipIf(!existsSync(SKILL))(
  "a builder's worktree made by the coordinate skill's command shows under Other worktrees and is cleaned once merged",
  async () => {
    const skill = readFileSync(SKILL, 'utf8');
    const command = /`(git worktree add \.ape\/worktrees\/<slice> -b <branch> main)`/.exec(
      skill,
    )?.[1];
    expect(command).toBeDefined();
    expect(readFileSync(join(TOP, 'AGENTS.md'), 'utf8')).toContain('`.ape/worktrees/<slice>`');
    const root = repo();
    const args = (command ?? '')
      .replace('<slice>', 'W9')
      .replace('<branch>', 'w9/build')
      .split(' ')
      .slice(1);
    git(root, ...args);
    const path = join(root, '.ape', 'worktrees', 'W9');
    expect((await workFacts(root))?.others).toEqual([
      { path: expect.stringMatching(/\.ape\/worktrees\/W9$/), branch: 'w9/build' },
    ]);
    write(path, 'slice.txt', 'built\n');
    commit(path);
    const none = async () => new Set<string>();
    // Not merged yet: it stays.
    expect((await worktreesAnswer(root, { clean: true, holders: none })).worktrees).toMatchObject([
      { branch: 'w9/build', state: 'unmerged' },
    ]);
    git(root, 'merge', '--quiet', '--no-ff', '-m', 'Merge w9/build', 'w9/build');
    expect((await worktreesAnswer(root, { clean: true, holders: none })).worktrees).toMatchObject([
      { branch: 'w9/build', state: 'removed' },
    ]);
    expect(existsSync(path)).toBe(false);
    expect((await workFacts(root))?.others).toEqual([]);
  },
);
