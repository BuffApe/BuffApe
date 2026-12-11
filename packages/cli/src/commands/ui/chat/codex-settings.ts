import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { CODEX_SETTINGS } from '../../agents/files.ts';
import { readAuthoritySync } from '../../authority-read.ts';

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

/**
 * Main's committed file, read verified (authority-read.ts) at the commit an open ACP turn noted or
 * main by name; throws when there is no main, or when the read is forged, held or blocked.
 */
function mainSettings(root: string): string | undefined {
  const { bytes, commit } = readAuthoritySync(root, CODEX_SETTINGS);
  if (!commit) throw new Error('no main');
  return bytes?.toString('utf8').replaceAll('\r\n', '\n');
}

function settings(folder: string): string | undefined {
  try {
    return readFileSync(join(folder, CODEX_SETTINGS), 'utf8').replaceAll('\r\n', '\n');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
