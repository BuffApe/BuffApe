import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { hostGitSync } from './commands/safe-git.ts';
import { versionOnMain } from './commands/ui/prototype-main.ts';

it('checks exact commits against local main, including divergent, future and unknown commits', async () => {
  const root = mkdtempSync(join(tmpdir(), 'buffcore-version-main-'));
  const git = (...args: string[]) => hostGitSync(root, args).trim();
  const commit = (message: string) => {
    git('commit', '--quiet', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-qb', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.test');
    const ancestor = commit('prototype');
    git('switch', '-qc', 'side');
    const side = commit('only on side');
    git('switch', '-q', 'main');
    const main = commit('main advances');
    git('tag', 'main', side);
    git('switch', '-qc', 'next');
    const next = commit('newer than main');

    await expect(versionOnMain(root, ancestor)).resolves.toBe(true);
    await expect(versionOnMain(root, main)).resolves.toBe(true);
    await expect(versionOnMain(root, side)).resolves.toBe(false);
    await expect(versionOnMain(root, next)).resolves.toBe(false);
    await expect(versionOnMain(root, '0'.repeat(40))).resolves.toBeUndefined();
    await expect(versionOnMain(root, 'main')).resolves.toBeUndefined();
    expect(git('rev-parse', 'HEAD')).toBe(next);
    expect(git('rev-parse', 'refs/heads/main')).toBe(main);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);
