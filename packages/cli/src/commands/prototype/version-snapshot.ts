// Reading the committed snapshot a version stands on: the newest one, or a recorded version's own.
import { createHash } from 'node:crypto';
import type { PrototypeVersion } from '@buffcore/contracts/approvals';
import { commitSnapshotFile } from './commit-model.ts';
import type { DataModel } from './data-model.ts';
import { t } from './messages.ts';
import { type GitRead, git, gitBytes } from './report.ts';
import { snapshotContents } from './review-snapshot.ts';

const digest = (content: Buffer) => createHash('sha256').update(content).digest('hex');

/** The newest committed snapshot, using the same folder convention as `snapshot` and `data`. */
export function versionSnapshot(
  root: string,
  commit: string,
  version?: PrototypeVersion,
  execute?: GitRead,
) {
  const snapshot = version
    ? recordedSnapshot(root, version, execute)
    : commitSnapshotFile<DataModel>(
        root,
        commit,
        'data.json',
        t('prototype.snapshotFiles'),
        execute,
      ).snapshot;
  const read = (name: string) =>
    gitBytes(
      root,
      ['show', `${version ? 'HEAD' : commit}:./prototype/snapshots/${snapshot}/${name}`],
      execute,
    );
  const reportBytes = read('report.json');
  const dataBytes = read('data.json');
  const contents = snapshotContents(reportBytes, dataBytes);
  if (
    version &&
    (contents.fingerprints.data !== version.data || contents.fingerprints.design !== version.design)
  )
    throw new Error(t('prototype.snapshotMismatch'));
  return {
    snapshot,
    ...contents,
  };
}

/** A version's source commit may predate its snapshot: locate the report by its stored hash. */
function recordedSnapshot(root: string, version: PrototypeVersion, execute?: GitRead): string {
  try {
    git(root, ['rev-parse', '--verify', `${version.commit}^{commit}`], execute);
  } catch (cause) {
    throw new Error(t('prototype.unknownCommit', { commit: version.commit }), { cause });
  }
  const files = git(
    root,
    ['ls-tree', '-r', '--name-only', 'HEAD', '--', 'prototype/snapshots/'],
    execute,
  ).split('\n');
  for (const file of files.filter((name) => name.endsWith('/report.json'))) {
    const bytes = gitBytes(root, ['show', `HEAD:./${file}`], execute);
    if (
      digest(bytes) === version.report &&
      files.includes(file.replace(/report\.json$/, 'data.json'))
    )
      return file.split('/').at(-2) as string;
  }
  throw new Error(t('prototype.noRecordedSnapshot', { commit: version.commit }));
}
