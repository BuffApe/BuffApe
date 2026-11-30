import type { PrototypeVersion } from '@buffcore/contracts/approvals';
import { hostGitBytes } from '../safe-git.ts';
import { CompareFailure, type CompareReason, reading } from './compare-failure.ts';
import { modelChanges } from './data-model.ts';
import { number, t } from './messages.ts';
import { MilestoneVersionsPending } from './milestone-key.ts';
import { type GitRead, git } from './report.ts';
import { requireFinishedReport } from './snapshot-trust.ts';
import { pickVersion, readVersions, VersionRefusal, versionSnapshot } from './versions.ts';

const compareGit: GitRead = (root, args) =>
  reading('noGit', () => hostGitBytes(root, args, { timeout: 30_000 }));

/** A saved version's snapshot, or the checked-out commit's: its report must be a finished one. */
function snapshotOf(
  root: string,
  commit: string,
  reason: CompareReason,
  version?: PrototypeVersion,
) {
  return reading(
    reason,
    () => {
      const snapshot = versionSnapshot(root, commit, version, compareGit);
      requireFinishedReport(snapshot.report, snapshot.snapshot);
      return snapshot;
    },
    version?.version,
  );
}

/** Compare saved versions, or one saved version with the checked-out commit's snapshot. */
export function compareVersions(root: string, change: string, a: number, b?: number) {
  const refused = (error: unknown, reason: CompareReason) => {
    if (error instanceof MilestoneVersionsPending) return error;
    return error instanceof VersionRefusal ? new CompareFailure(reason) : error;
  };
  let record: ReturnType<typeof readVersions>;
  try {
    record = readVersions(root, change);
  } catch (error) {
    throw refused(error, 'unknownChange');
  }
  const pick = (version: number) => {
    try {
      return pickVersion(record, version);
    } catch (error) {
      throw refused(error, 'noVersion');
    }
  };
  const from = pick(a);
  const to = b === undefined ? undefined : pick(b);
  const commit = to?.commit ?? git(root, ['rev-parse', 'HEAD'], compareGit);
  const before = snapshotOf(root, from.commit, 'noFromSnapshot', from);
  const after = snapshotOf(root, commit, to ? 'noToSnapshot' : 'noCheckoutSnapshot', to);
  const was = new Set(before.report.scenes.map((scene) => scene.key));
  const now = new Set(after.report.scenes.map((scene) => scene.key));
  return {
    ok: true,
    change,
    from: { version: from.version, commit: from.commit },
    to: { version: to?.version ?? null, commit },
    changes: reading('unexpected', () => modelChanges(before.model, after.model)),
    design: {
      before: before.fingerprints.design,
      after: after.fingerprints.design,
      changed: before.fingerprints.design !== after.fingerprints.design,
    },
    scenes: {
      added: [...now].filter((key) => !was.has(key)),
      removed: [...was].filter((key) => !now.has(key)),
    },
  };
}

/** The sentence for a comparison where nothing changed, or nothing when something did. */
export function sameWords(result: ReturnType<typeof compareVersions>): string | undefined {
  const { changes, design, scenes, from, to } = result;
  if (changes.length || design.changed || scenes.added.length || scenes.removed.length) return;
  return to.version === null
    ? t('prototype.compareSameCheckout', { from: number(from.version) })
    : t('prototype.compareSame', { from: number(from.version), to: number(to.version) });
}
