import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { CODEX_SETTINGS } from '../../agents/files.ts';

/**
 * A trusted folder's `.codex/config.toml` is read by Codex, and the studio passes no `sandbox_mode`
 * or `default_permissions` of its own, so a turn that rewrote the file would loosen the next one.
 * Only main's committed file is trusted; local edits in the product's folder are not a baseline.
 */
export function codexSettingsChanged(product: string, folder: string): boolean {
  if (!relative(product, folder)) return false;
  try {
    return mainSettings(repositoryRoot(product)) !== settings(repositoryRoot(folder));
  } catch {
    return true;
  }
}

export function repositoryRoot(folder: string): string {
  for (let dir = resolve(folder); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) throw new Error('No repository');
  }
}

function mainSettings(root: string): string | undefined {
  try {
    return execFileSync(
      'git',
      ['--no-replace-objects', 'show', `refs/heads/main:${CODEX_SETTINGS}`],
      {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
        stdio: 'pipe',
        timeout: 2_000,
        env: { ...process.env, GIT_NO_LAZY_FETCH: '1', LC_ALL: 'C' },
      },
    ).replaceAll('\r\n', '\n');
  } catch (error) {
    // Git distinguishes an absent path on main from a missing ref or an unsuccessful read.
    const { status, stderr } = error as { status?: number; stderr?: string };
    if (
      status === 128 &&
      /^fatal: path '\.codex\/config\.toml' (?:does not exist in|exists on disk, but not in) 'refs\/heads\/main'\r?\n$/.test(
        stderr ?? '',
      )
    )
      return undefined;
    throw error;
  }
}

function settings(folder: string): string | undefined {
  try {
    return readFileSync(join(folder, CODEX_SETTINGS), 'utf8').replaceAll('\r\n', '\n');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
