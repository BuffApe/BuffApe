import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { t } from '../ui/command-environment.en.ts';
import { git, snapshotsDir } from './report.ts';

/** One ignored progress slot per product checkout, shared across commits and both snapshot doors. */
export function snapshotProgressDirectory(root: string, prefix: string): string {
  const dir = git(root, ['rev-parse', '--absolute-git-dir']);
  const product = createHash('sha256').update(prefix).digest('hex');
  return join(dir, 'ape-validation', `snapshot-progress-${product}`);
}

/** A validation never changes the files that a person commits for prototype approval. */
export function validationDirectory(
  root: string,
  commit = process.env.APE_SNAPSHOT_VALIDATION_COMMIT,
): string {
  if (commit === undefined) return snapshotsDir(root);
  if (!/^[a-f0-9]{40}$/.test(commit) || git(root, ['rev-parse', 'HEAD']) !== commit)
    throw new Error(t('checks.snapshot.commit'));
  const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return join(common, 'ape-validation', commit, 'snapshots');
}
