import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export function initFixtureGit(root: string): void {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, stdio: 'pipe', windowsHide: true });
  git('init', '-q', '-b', 'main');
  git('config', '--local', 'user.name', 'Fixture');
  git('config', '--local', 'user.email', 'fixture@example.test');
  // Codex launch checks for nested folders need a committed main ref.
  git(
    '-c',
    `core.hooksPath=${join(root, '.no-hooks')}`,
    '-c',
    'commit.gpgSign=false',
    'commit',
    '--allow-empty',
    '-qm',
    'Fixture',
  );
}
