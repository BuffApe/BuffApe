import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type WorktreeLine,
  type WorktreesAnswer,
  worktreesAnswer,
  worktreesExit,
  worktreesText,
} from './commands/worktrees-command.ts';
import { branchTree, clearRepos, git, repo, write } from './test/worktree-fixture.ts';

vi.setConfig({ testTimeout: 60_000 });
afterEach(clearRepos);

/** One worktree of each kind: merged and clean, not merged, uncommitted, in use, detached. */
function kinds() {
  const root = repo();
  const at = (name: string) => join(root, '.ape', 'worktrees', name);
  const merged = branchTree(root, 'w1/build', at('W1'), true);
  const open = branchTree(root, 'w2/build', at('W2'), false);
  const dirty = branchTree(root, 'w3/build', at('W3'), true);
  write(dirty, 'draft.txt', 'not committed\n');
  const busy = branchTree(root, 'w4/build', at('W4'), true);
  git(root, 'worktree', 'add', '--quiet', '--detach', at('loose'), 'main');
  const holders = async (_: string, paths: readonly string[]) =>
    new Set(paths.filter((path) => path.endsWith('W4')));
  return { root, merged, open, dirty, busy, loose: at('loose'), holders };
}

const byName = (answer: WorktreesAnswer): Record<string, WorktreeLine | undefined> =>
  Object.fromEntries(answer.worktrees.map((w) => [w.path.split(/[\\/]/).at(-1), w]));

describe('ape worktrees', () => {
  it('lists every worktree with its state, and its size when asked, removing nothing', async () => {
    const { root, holders, merged } = kinds();
    const answer = await worktreesAnswer(root, { size: true, holders });
    const states = Object.fromEntries(
      Object.entries(byName(answer)).map(([name, w]) => [name, w?.state]),
    );
    expect(states).toEqual({
      W1: 'merged',
      W2: 'unmerged',
      W3: 'dirty',
      W4: 'inUse',
      loose: 'unmerged',
    });
    expect(byName(answer).W1).toMatchObject({ branch: 'w1/build', change: null });
    expect(byName(answer).loose?.branch).toBeNull();
    expect(answer.worktrees.every((w) => typeof w.bytes === 'number' && w.bytes > 0)).toBe(true);
    expect(existsSync(merged)).toBe(true);
    expect(worktreesExit(answer, false)).toBe(0);
    expect(worktreesText(answer, false)).toContain('5 worktrees');
  });

  it('clean removes only the merged, clean, unused ones, keeps every branch and says why', async () => {
    const { root, holders, merged, open, dirty, busy, loose } = kinds();
    const answer = await worktreesAnswer(root, { clean: true, holders });
    expect(byName(answer).W1?.state).toBe('removed');
    expect(existsSync(merged)).toBe(false);
    for (const path of [open, dirty, busy, loose]) expect(existsSync(path)).toBe(true);
    for (const branch of ['w1/build', 'w2/build', 'w3/build', 'w4/build'])
      expect(git(root, 'branch', '--list', branch)).toContain(branch);
    expect(worktreesExit(answer, true)).toBe(0);
    const text = worktreesText(answer, true);
    expect(text).toContain('Removed 1 worktree; kept 4 worktrees. Branches stay.');
    expect(text).toContain('it has uncommitted work.');
    expect(text).toContain('its branch is not merged into main.');
    expect(text).toContain('a studio turn or a program is using it.');
    // JSON for programs: the same facts, nothing more to parse.
    expect(JSON.parse(JSON.stringify(answer))).toMatchObject({ ok: true });
  });

  it('removes long package paths and a junction without reaching outside the worktree', async () => {
    const root = repo();
    const path = branchTree(root, 'w5/build', join(root, '.ape', 'worktrees', 'W5'), true);
    const outside = mkdtempSync(join(tmpdir(), 'buffcore-sweep-outside-'));
    try {
      writeFileSync(join(outside, 'keep.txt'), 'stays\n');
      let deep = join(path, 'node_modules', '.pnpm');
      while (deep.length < 300) deep = join(deep, 'a-long-package-folder-name');
      mkdirSync(deep, { recursive: true });
      writeFileSync(join(deep, 'index.js'), '1');
      const kind = process.platform === 'win32' ? 'junction' : 'dir';
      symlinkSync(outside, join(path, 'node_modules', 'outside'), kind);
      mkdirSync(join(path, 'packages', 'one', 'node_modules'), { recursive: true });
      symlinkSync(outside, join(path, 'packages', 'one', 'node_modules', 'outside'), kind);
      const answer = await worktreesAnswer(root, { clean: true, holders: async () => new Set() });
      expect(answer.worktrees.map((w) => w.state)).toEqual(['removed']);
      expect(existsSync(path)).toBe(false);
      expect(readdirSync(outside)).toEqual(['keep.txt']);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('keeps everything when it cannot tell what is in use, and exits 2 outside a repository', async () => {
    const { root, merged } = kinds();
    const answer = await worktreesAnswer(root, {
      clean: true,
      holders: async () => {
        throw new Error('no process table');
      },
    });
    expect(byName(answer).W1?.state).toBe('inUse');
    expect(existsSync(merged)).toBe(true);
    const plain = mkdtempSync(join(tmpdir(), 'buffcore-sweep-plain-'));
    try {
      const none = await worktreesAnswer(plain, {});
      expect(none.ok).toBe(false);
      expect(worktreesExit(none, false)).toBe(2);
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });
});
