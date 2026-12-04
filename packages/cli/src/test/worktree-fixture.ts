// Git repositories in temp folders with linked worktrees, for the worktree sweep and `ape worktrees`.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const roots: string[] = [];
export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const write = (root: string, name: string, text: string) =>
  writeFileSync(join(root, name), text);
export const commit = (cwd: string, message = 'fixture') => {
  git(cwd, 'add', '.');
  git(cwd, 'commit', '--quiet', '-m', message);
};

/** A repository on main with one commit; removed by `clearRepos`. */
export function repo() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'buffcore-sweep-')));
  roots.push(root);
  git(root, 'init', '--quiet', '-b', 'main');
  for (const [key, value] of [
    ['user.name', 'Fixture'],
    ['user.email', 'fixture@example.test'],
    ['core.autocrlf', 'false'],
    ['commit.gpgsign', 'false'],
  ])
    git(root, 'config', key ?? '', value ?? '');
  write(root, '.gitignore', '.ape/\nnode_modules/\n');
  write(root, 'base.txt', 'base\n');
  commit(root);
  return root;
}

/** A worktree on `branch` with one commit; `merged` brings it into main with a merge commit. */
export function branchTree(root: string, branch: string, path: string, merged: boolean) {
  git(root, 'worktree', 'add', '--quiet', '-b', branch, path);
  write(path, `${branch.replaceAll('/', '-')}.txt`, `${branch}\n`);
  commit(path);
  if (merged) git(root, 'merge', '--quiet', '--no-ff', '-m', `Merge ${branch}`, branch);
  return path;
}

export function clearRepos() {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(realpathSync.native(tmpdir()))) throw new Error('Unexpected test path');
    rmSync(root, { recursive: true, force: true });
  }
}
