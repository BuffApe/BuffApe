import {
  approvalHolds,
  type PrototypeVersion,
  type PrototypeVersions,
} from '@buffcore/contracts/approvals';
import { ApprovalRefusal } from '../approval-rules.ts';
import { number, t } from './messages.ts';

export function pickVersion(record: PrototypeVersions, version?: number): PrototypeVersion {
  const wanted = version ?? record.versions.at(-1)?.version;
  const found = record.versions.find((entry) => entry.version === wanted);
  if (!found)
    throw new ApprovalRefusal(
      t('prototype.missing', {
        change: record.change,
        version: wanted === undefined ? '—' : number(wanted),
      }),
    );
  return found;
}

/** The held approval's version, from a record the caller already read (a file, or main's commit). */
export function approvedIn(
  record: PrototypeVersions,
  change: string,
  now = new Date(),
): PrototypeVersion {
  if (!record.approved || !approvalHolds(record.approved.approval, now))
    throw new Error(t('prototype.noApproval', { change }));
  const chosen = pickVersion(record, record.approved.version);
  if (
    record.approved.approval.signatures.some(
      (s) =>
        s.commit !== chosen.commit ||
        s.fingerprint !== `${chosen.report}:${chosen.data}:${chosen.design}`,
    )
  )
    throw new Error(t('prototype.noApproval', { change }));
  return chosen;
}
