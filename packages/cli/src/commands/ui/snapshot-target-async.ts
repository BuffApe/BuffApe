// The release proof's Git reads without blocking the event loop (HOT93): the studio's cached
// facts read main's definition and the evidence files here; the sync twins serve the gates.
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { hostGit } from '../safe-git.ts';
import { t } from './command-environment.en.ts';
import { checkoutRootAsync } from './command-environment.ts';
import { definitionQuery, type SnapshotTarget } from './snapshot-evidence.ts';

// A Git that does not answer is a failed read, never a refresh that waits for ever.
const GIT_TIMEOUT_MS = 10_000;

async function git(root: string, args: string[], input?: string): Promise<string> {
  try {
    return (
      await hostGit(root, args, {
        maxBuffer: 64 * 1024 * 1024,
        timeout: GIT_TIMEOUT_MS,
        ...(input === undefined ? {} : { input }),
      })
    ).trim();
  } catch {
    throw new Error(t('checks.snapshot.definition'));
  }
}

/** The evidence and lock files beside Git's common directory. */
export async function snapshotFilesAsync(
  root: string,
): Promise<{ evidence: string; lock: string }> {
  const common = realpathSync.native(
    await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
  );
  return {
    evidence: join(common, 'ape-snapshot-evidence.json'),
    lock: join(common, 'ape-snapshot-validation.lock'),
  };
}

/** `snapshotTarget`, asynchronously. */
export async function snapshotTargetAsync(root: string): Promise<SnapshotTarget> {
  const main = await checkoutRootAsync(root, 'main');
  const commit = await git(main, ['rev-parse', '--verify', 'HEAD']);
  const query = definitionQuery(main, commit);
  const definition = query.read(await git(main, query.list(await git(main, query.emptyTree, ''))));
  if (!definition.product) throw new Error(t('checks.snapshot.definition'));
  return { root: main, commit, required: definition.prototype };
}
