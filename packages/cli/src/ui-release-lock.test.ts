import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from './commands/change-merge.en.ts';
import { lockPath, mergeOne } from './commands/change-merge.ts';
import { freeReleaseLock } from './commands/ui/deploy-run.ts';
import { mergeView } from './commands/ui/snapshot-view.ts';

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-release-lock-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a release's hold on the merge lock", () => {
  it('removes only its own lock, and never throws when the lock is already gone', () => {
    const path = join(temp(), 'ape-merge.lock');
    // A person deleted it while the deploy ran (a refusal names the file): the run's end is quiet.
    expect(() => freeReleaseLock(path, 'release:aaa')).not.toThrow();
    // A merge took the lock since: the release leaves it alone.
    writeFileSync(path, 'C-012');
    freeReleaseLock(path, 'release:aaa');
    expect(readFileSync(path, 'utf8')).toBe('C-012');
    // Another release's lock is not this one's either.
    writeFileSync(path, 'release:bbb');
    freeReleaseLock(path, 'release:aaa');
    expect(existsSync(path)).toBe(true);
    // Its own lock goes.
    writeFileSync(path, 'release:aaa');
    freeReleaseLock(path, 'release:aaa');
    expect(existsSync(path)).toBe(false);
  });

  it('tells a merge refused during a release that a release is deploying', async () => {
    const root = temp();
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd,
      });
    git(root, 'init', '-q', '-b', 'main');
    writeFileSync(join(root, 'a.txt'), 'a');
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'base');
    // A real change: its branch and worktree exist, so the merge reaches the release lock.
    const tree = join(temp(), 'tree');
    git(root, 'worktree', 'add', '-q', '-b', 'change/C-001-x', tree);
    writeFileSync(join(tree, 'b.txt'), 'b');
    git(tree, 'add', '.');
    git(tree, 'commit', '-q', '-m', 'work');
    const before = git(root, 'rev-parse', 'main').toString();
    const path = await lockPath(root);
    writeFileSync(path, 'release:abc');
    const result = await mergeOne(root, 'C-001');
    expect(mergeView(result)).toMatchObject({
      ok: false,
      reason: 'busy',
      detail: t('change.merge.releasing'),
    });
    expect(readFileSync(path, 'utf8')).toBe('release:abc');
    expect(git(root, 'rev-parse', 'main').toString()).toBe(before);
  }, 120_000);
});
