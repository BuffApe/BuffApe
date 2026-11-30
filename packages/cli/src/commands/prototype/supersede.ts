import {
  type Approval,
  approvalHolds,
  isAgentChoice,
  type PrototypeVersion,
  type PrototypeVersions,
  signatureCount,
} from '@buffcore/contracts/approvals';
import { ApprovalRefusal } from '../approval-rules.ts';
import { number, t } from './messages.ts';

/** A held approval gives way only to the newest recorded version, when that one is later. */
export function supersedes(record: PrototypeVersions, version?: number): boolean {
  const latest = record.versions.at(-1)?.version ?? 0;
  return !!record.approved && latest > record.approved.version && (version ?? latest) === latest;
}

/** Refuse, in one fixed sentence, a signature that cannot replace the held approval. */
export function refuseOlder(record: PrototypeVersions, version?: number, agent?: string): void {
  const held = record.approved?.version ?? 0;
  const latest = record.versions.at(-1)?.version ?? 0;
  const words = { change: record.change, version: number(held), latest: number(latest) };
  if (latest <= held || version === held) throw new ApprovalRefusal(t('prototype.approved', words));
  // An agent or Autopilot never signs beside a person's held approval, as before.
  if (agent !== undefined && record.approved && personHeld(record.approved.approval))
    throw new ApprovalRefusal(personOnly(record.change, held));
  if (!supersedes(record, version)) throw new ApprovalRefusal(t('prototype.olderVersion', words));
}

/** Only a person replaces a person's approval: the sentence an agent or Autopilot hears. */
export const personOnly = (change: string, version: number) =>
  t('prototype.personReplaces', { change, version: number(version) });

/** A round is all a person's when every signature is: no agent signed it. */
export const byPerson = (approval: Approval) =>
  approval.signatures.length > 0 && approval.signatures.every((s) => s.agent === undefined);

/**
 * A held approval is a person's unless it is an agent's choice (no rule, every signature an
 * agent's): one person's signature beside an agent's makes it a person's. Local and hosted alike.
 */
export const personHeld = (approval: Approval) => !isAgentChoice(approval);

/** Whether a newer round may take a held approval's place: a person's gives way to people only. */
export const mayReplace = (held: Approval, next: Approval) => !personHeld(held) || byPerson(next);

/** Whether each signature ever counts, so a clock behind the signer's does not undercount. */
export const ever = new Date(8.64e15);

/** Why coding waits once a newer version is recorded beside the approval in force. */
export function newerWaits(record: PrototypeVersions, version: number) {
  // Counted once someone signed the newer version, as the Work page counts it.
  const round = record.pending?.version === version ? record.pending.approval : undefined;
  const { needed, signed } = round ? signatureCount(round, ever) : { needed: 1, signed: 0 };
  return needed > 1
    ? t('prototype.newerSigned', {
        version: number(version),
        signed: number(signed),
        needed: number(needed),
      })
    : t('prototype.newerWaits', { version: number(version) });
}

/**
 * Sign the newest version beside the held approval, which stays in force until the new round holds
 * under its rule. Then, in the same single write, the held approval moves to `superseded` and the
 * new one takes its place: a crash leaves the old record or the new one, never no approval.
 */
export function signNewest(
  record: PrototypeVersions,
  version: number | undefined,
  agent: string | undefined,
  now: Date,
  sign: (previous: Approval | undefined, chosen: PrototypeVersion) => Approval,
): void {
  refuseOlder(record, version, agent);
  const held = record.approved;
  const chosen = record.versions.at(-1);
  if (!held || !chosen) return;
  // Signatures for a version that is no longer the newest are ignored: the round starts afresh.
  const round = record.pending?.version === chosen.version ? record.pending.approval : undefined;
  const approval = sign(round, chosen);
  if (!approvalHolds(approval, now)) {
    record.pending = { version: chosen.version, approval };
    return;
  }
  record.superseded = [...(record.superseded ?? []), held];
  record.approved = { version: chosen.version, approval };
  delete record.pending;
}
