/**
 * Keeps a run's scrubbed files as fixtures under `<out>/<agent-id>/`, only after the repository's
 * secret rules pass on them: the pre-commit hook (`scripts/check-secrets.mjs`, by file name) and
 * `ape check secrets` (`findSecrets`, by content), both run on a staging copy. If anything is
 * flagged, nothing is saved and the hits come back (never the values).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findSecrets } from '../../src/commands/check-secrets.ts';
import { withoutGit } from './toy.ts';

const HOOK = fileURLToPath(new URL('../../../../scripts/check-secrets.mjs', import.meta.url));

/** The secret rules' hits on these files, by name and by content. */
export function secretHits(files: Record<string, string>): string[] {
  const staging = mkdtempSync(join(tmpdir(), 'ape-live-check-'));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(staging, name), text);
    const env = withoutGit();
    execFileSync('git', ['init', '-q'], { cwd: staging, stdio: 'ignore', env });
    execFileSync('git', ['add', '-A'], { cwd: staging, stdio: 'ignore', env });
    const hits = findSecrets(staging);
    const hook = spawnSync(process.execPath, [HOOK], {
      cwd: staging,
      encoding: 'utf8',
      env: { ...env, APE_ALLOW_LINKED: '1' },
    });
    if (hook.status !== 0) hits.push(`check-secrets.mjs: ${hook.stderr.trim() || 'refused'}`);
    return hits;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

/** Saves the files under `<out>/<agent>/` (replacing what was there), or returns the hits. */
export function saveFixtures(
  out: string,
  agent: string,
  files: Record<string, string>,
): { saved: string | null; hits: string[] } {
  const hits = secretHits(files);
  if (hits.length) return { saved: null, hits };
  const folder = join(out, agent);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return { saved: folder, hits };
}
