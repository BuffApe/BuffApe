import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ApprovalRule,
  type MilestonePrototypeVersion,
  milestonePrototypeVersionsSchema,
} from '@buffcore/contracts/approvals';
import type { ApprovalRequest, ApprovalResult, MilestoneHistory } from './approval-contract.ts';
import {
  CHANGED,
  type Evaluation,
  granted,
  type Read,
  refused,
  UNAVAILABLE,
} from './final-approval-grant.ts';
import {
  type milestoneContext,
  planSource,
  readMilestoneMembership,
} from './milestone-membership.ts';
import {
  artifactOf,
  authorizedChange,
  completed,
  fingerprintOf,
  sameArtifact,
  signedBy,
} from './milestone-policy.ts';
import { reviewUnchanged } from './milestone-source.ts';
import { milestoneJson } from './milestone-versions.ts';

/** Private write helper of final-approval: Record and sign decide one exact record change. */
export function write(
  request: ApprovalRequest,
  history: MilestoneHistory,
  rule: ApprovalRule | undefined,
  now: Date,
  read: Read,
  context: ReturnType<typeof milestoneContext>,
): Partial<Evaluation> {
  const { purpose, root, authority, expected } = request;
  const { milestone, record } = history;
  const live = read(`live:${milestone}`, () =>
    readMilestoneMembership(planSource(root), milestone),
  );
  if (!live.covers.length) return { result: refused('prototype.noCovers') };
  const newest = record.versions.at(-1);
  if (purpose === 'sign') {
    // A signature always names the version the person was shown.
    if (!expected) return { result: CHANGED };
    if (!newest?.covers.length) return { result: refused('prototype.noCovers') };
    const artifact = artifactOf(milestone, newest);
    if (!sameArtifact(expected, artifact)) return { result: CHANGED };
    const review = source(() => reviewUnchanged(root, newest.commit, 'sign'));
    if (review !== true) return { result: review || refused('prototype.fullSnapshot') };
    if (JSON.stringify(newest.covers) !== JSON.stringify(live.covers))
      return {
        result: refused('prototype.milestoneNext', {
          change: live.covers.find((id) => !newest.covers.includes(id)) ?? milestone,
          milestone,
        }),
      };
    if (authority.mode === 'hosted') return { ask: [artifact] };
    const signer = authority.signer;
    if (!signer) return { result: refused('prototype.identity') };
    // A repeated sign by the same signer returns the existing result and writes nothing.
    if (signedBy(newest.approval, signer))
      return { result: signedResult(history, newest, rule, now) };
  }
  return saved(request, history, rule, now, live.covers, context);
}

/** The candidate must replace exactly the validated record on disk with one authorized change. */
function saved(
  request: ApprovalRequest,
  history: MilestoneHistory,
  rule: ApprovalRule | undefined,
  now: Date,
  covers: string[],
  context: ReturnType<typeof milestoneContext>,
): Partial<Evaluation> {
  const { purpose, root, candidate, authority, proof } = request;
  const { milestone, record } = history;
  const path = join(root, `prototype/versions/milestones/${milestone}.json`);
  const base = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (!candidate || candidate.base !== base || !validated(base, history))
    return { result: CHANGED };
  const added = authorizedChange(record, candidate.bytes, {
    purpose: purpose as 'record' | 'sign',
    ...(authority.mode === 'local' && authority.signer ? { signer: authority.signer } : {}),
    ...(rule ? { rule } : {}),
    now,
  });
  if (!added) return { result: CHANGED };
  const artifact = artifactOf(milestone, added);
  if (purpose === 'sign')
    return {
      result: completed(added.approval, now, rule)
        ? granted('sign', history, artifact, added, candidate)
        : Object.freeze({ kind: 'partial', history, artifact, write: candidate }),
    };
  const snapshot =
    proof &&
    proof.commit === added.commit &&
    `${proof.report}:${proof.data}:${proof.design}` === fingerprintOf(added);
  if (!snapshot || JSON.stringify(added.covers) !== JSON.stringify(covers))
    return { result: refused('prototype.fullSnapshot') };
  // An ancestor of HEAD whose own plan derives exactly these covers, with no source change since.
  const frozen = source(
    () =>
      JSON.stringify(context.membership(milestone, added.commit).covers) ===
        JSON.stringify(added.covers) && reviewUnchanged(root, added.commit, 'record'),
  );
  if (frozen !== true) return { result: frozen || refused('prototype.fullSnapshot') };
  return { result: granted('record', history, artifact, added, candidate) };
}

/** The bytes on disk are the record this request validated (the ref's, when one is pinned). */
function validated(base: string | null, history: MilestoneHistory): boolean {
  if (base === null) return false;
  try {
    const parsed = milestonePrototypeVersionsSchema.parse(milestoneJson(base));
    return JSON.stringify(parsed) === JSON.stringify(history.record);
  } catch {
    return false;
  }
}

const signedResult = (
  history: MilestoneHistory,
  version: MilestonePrototypeVersion,
  rule: ApprovalRule | undefined,
  now: Date,
): ApprovalResult => {
  const artifact = artifactOf(history.milestone, version);
  return completed(version.approval, now, rule)
    ? granted('sign', history, artifact, version)
    : Object.freeze({ kind: 'partial', history, artifact });
};

/** A source predicate's answer, or the unavailable refusal when it cannot be computed. */
function source(check: () => boolean): boolean | ApprovalResult {
  try {
    return check();
  } catch {
    return UNAVAILABLE;
  }
}
