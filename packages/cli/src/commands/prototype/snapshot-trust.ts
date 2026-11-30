// What a recorded version trusts (docs/plans/snapshot-trust.md). A whole run writes its report last,
// after every scene was drawn, so a report that lists no scene, lists one scene twice, lists a scene
// with no shots, or sits in a folder that is not its own commit is not from a run that finished: it
// is refused in plain words, never recorded. The commit's own scene list is compared in Record's
// look check (`record-look.ts`), where the commit's code is read.
import { ApprovalRefusal } from '../approval-rules.ts';
import { t } from './messages.ts';
import type { SnapshotReport } from './report.ts';

/** A report that is not from a run that finished (the studio shows this sentence as its own). */
export class UnfinishedSnapshot extends ApprovalRefusal {}
const unfinished = () => new UnfinishedSnapshot(t('prototype.unfinishedSnapshot'));

/** A committed report's bytes as a report; bytes cut short (a run that died) are not one. */
export function parseReport(bytes: Buffer | string): SnapshotReport {
  try {
    const report: unknown = JSON.parse(String(bytes));
    if (report && typeof report === 'object' && !Array.isArray(report))
      return report as SnapshotReport;
  } catch {}
  throw unfinished();
}

/** `folder` is the snapshot's folder name when the caller read it; it must be the report's commit. */
export function requireFinishedReport(report: SnapshotReport, folder?: string): void {
  const scenes = Array.isArray(report.scenes) ? report.scenes : [];
  const keys = new Set(scenes.map((scene) => scene?.key));
  const shot = scenes.every(
    (scene) =>
      scene?.screenshots !== null &&
      typeof scene?.screenshots === 'object' &&
      Object.keys(scene.screenshots).length > 0,
  );
  // A run names its folder by the commit it was taken at, as `report.commit` says it: the same
  // hex name (7 to 64 digits), never another prefix, another commit or `latest`.
  const named =
    folder === undefined || (/^[0-9a-f]{7,64}$/.test(folder) && folder === report.commit);
  if (!scenes.length || keys.size !== scenes.length || !shot || !named) throw unfinished();
}
