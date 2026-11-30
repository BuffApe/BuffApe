import {
  type Approval,
  type ApprovalRule,
  approvalHolds,
  isAgentChoice,
  type MilestonePrototypeVersion,
  type MilestonePrototypeVersions,
  milestonePrototypeVersionsSchema,
  ruleDeadline,
  type Signature,
} from '@buffcore/contracts/approvals';
import { signApproval } from '../approval-rules.ts';
import type {
  ApprovalPurpose,
  ApprovalScope,
  ExpectedArtifact,
  Signer,
} from './approval-contract.ts';
import { milestoneJson } from './milestone-versions.ts';

/** Which scope each purpose may name. Any pair not listed is refused. */
const MATRIX: Record<ApprovalPurpose, readonly ('change' | 'milestone')[]> = {
  history: ['change', 'milestone'],
  data: ['change', 'milestone'],
  attribution: ['change', 'milestone'],
  build: ['change', 'milestone'],
  record: ['milestone'],
  sign: ['milestone'],
  merge: ['change'],
};
export const scopeAllowed = (purpose: ApprovalPurpose, scope: ApprovalScope): boolean =>
  MATRIX[purpose]?.includes('change' in scope ? 'change' : 'milestone') ?? false;

export const fingerprintOf = (version: MilestonePrototypeVersion) =>
  `${version.report}:${version.data}:${version.design}`;

export const artifactOf = (
  milestone: string,
  version: MilestonePrototypeVersion,
): ExpectedArtifact =>
  Object.freeze({
    kind: 'prototype',
    scope: Object.freeze({ milestone }),
    version: version.version,
    commit: version.commit,
    fingerprint: fingerprintOf(version),
  });

/** Strict identity: a change artifact never equals a milestone artifact. */
export const sameArtifact = (a: ExpectedArtifact, b: ExpectedArtifact): boolean =>
  a.kind === b.kind &&
  JSON.stringify(a.scope) === JSON.stringify(b.scope) &&
  a.version === b.version &&
  a.commit === b.commit &&
  a.fingerprint === b.fingerprint;

/** A local grant holds under its pinned rule and today's rule; never a weaker substitute. */
export function completed(
  approval: Approval | undefined,
  now: Date,
  current: ApprovalRule | undefined,
): approval is Approval {
  if (approval?.kind !== 'prototype' || !approvalHolds(approval, now)) return false;
  return !current || approvalHolds({ ...approval, rule: current }, now);
}

const sameBy = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** The same signer: the same person, in any case, and the same agent (or none). */
export const signedBy = (approval: Approval | undefined, signer: Signer) =>
  !!approval?.signatures.some((s) => sameBy(s.by, signer.by) && s.agent === signer.agent);

/** The one spelling a milestone record is written in; any other spelling of it is refused. */
export const milestoneBytes = (record: MilestonePrototypeVersions) =>
  `${JSON.stringify(milestonePrototypeVersionsSchema.parse(record), null, 2)}\n`;

/** Parsed as the reader parses it, and only in its one canonical spelling. */
function canonical(bytes: string): MilestonePrototypeVersions | undefined {
  try {
    const record = milestonePrototypeVersionsSchema.parse(milestoneJson(bytes));
    return milestoneBytes(record) === bytes ? record : undefined;
  } catch {
    return;
  }
}

export type WriteContext = Readonly<{
  purpose: 'record' | 'sign';
  signer?: Signer;
  /** Today's local rule: a first signature pins it. */
  rule?: ApprovalRule;
  now: Date;
}>;

/**
 * The only change a write may make to the validated record `before`, returned as its version:
 * Record appends one unsigned version; sign adds the request's own signer to the newest version
 * (a person replaces an agent-only choice instead). The bytes must be exactly that record.
 */
export function authorizedChange(
  before: MilestonePrototypeVersions,
  bytes: string,
  context: WriteContext,
): MilestonePrototypeVersion | undefined {
  const next = canonical(bytes);
  const added = next?.versions.at(-1);
  if (!next || !added || next.milestone !== before.milestone) return;
  if (context.purpose === 'record') {
    const last = before.versions.at(-1);
    // The next number, no gap, at a time between the last version's and now.
    const at = Date.parse(added.at);
    const fresh =
      added.approval === undefined &&
      added.version === (last?.version ?? 0) + 1 &&
      at <= context.now.getTime() &&
      (!last || at >= Date.parse(last.at)) &&
      added.covers.length > 0;
    return fresh && same(next.versions.slice(0, -1), before.versions) ? added : undefined;
  }
  const old = before.versions.at(-1);
  const approval = old && signed(old, added.approval?.signatures.at(-1), context);
  if (!old || !approval) return;
  const version = { ...old, approval };
  const expected = { ...before, versions: [...before.versions.slice(0, -1), version] };
  return milestoneBytes(expected) === bytes ? version : undefined;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The approval after this signer signs `version` at the candidate's time, by the shared rules. */
function signed(
  version: MilestonePrototypeVersion,
  candidate: Signature | undefined,
  { signer, rule, now }: WriteContext,
): Approval | undefined {
  if (!signer || !candidate || !sameBy(candidate.by, signer.by)) return;
  const was = version.approval;
  const replace = isAgentChoice(was);
  // An agent never replaces an agent's choice; a person's signature never joins one.
  if (replace && signer.agent) return;
  const previous = replace ? undefined : was;
  const pinned = previous ? previous.rule : rule;
  // Auto never signs under a rule that names people.
  if (signer.agent && pinned) return;
  const at = Date.parse(candidate.at);
  if (!(at <= now.getTime()) || now.getTime() > (pinned ? ruleDeadline(pinned) : Infinity)) return;
  try {
    return signApproval(
      previous,
      'prototype',
      {
        by: candidate.by,
        at: candidate.at,
        commit: version.commit,
        fingerprint: fingerprintOf(version),
        ...(signer.role ? { role: signer.role } : {}),
        ...(signer.agent ? { agent: signer.agent } : {}),
      },
      rule,
    );
  } catch {
    return;
  }
}
