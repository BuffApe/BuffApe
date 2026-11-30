import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type MilestonePrototypeVersions,
  milestonePrototypeVersionsSchema,
} from '@buffcore/contracts/approvals';
import { ApprovalRefusal, approvalRule } from '../approval-rules.ts';
import type { ApprovalRequest, ApprovalResult, MilestoneHistory } from './approval-contract.ts';
import {
  type ApprovalReads,
  CHANGED,
  type Evaluation,
  heads,
  type Read,
  type Rules,
  refused,
  scoped,
  use,
} from './final-approval-grant.ts';
import { write } from './final-approval-write.ts';
import { t } from './messages.ts';
import { milestoneGit } from './milestone-git.ts';
import {
  changeMilestone,
  milestoneContext,
  type PlanSource,
  planSource,
} from './milestone-membership.ts';
import { scopeAllowed } from './milestone-policy.ts';
import { milestoneJson, readMilestoneVersions } from './milestone-versions.ts';

/** Private read helper of final-approval: the only place that reads raw milestone records. */
const REASONS = [
  'milestoneKey',
  'milestoneDuplicate',
  'milestoneRoadmap',
  'milestoneChanges',
  'milestoneMembership',
  'milestoneSource',
  'milestoneMissing',
  'milestoneRecord',
  'milestoneCovers',
  'milestoneApproval',
] as const;

/** Library refusals become closed keys; any other failure closes the grant with a fixed reason. */
function refusalOf(error: unknown, milestone: string): ApprovalResult {
  if (error instanceof ApprovalRefusal)
    for (const name of [milestone, 'M-NNN'])
      for (const reason of REASONS) {
        const key = `prototype.${reason}` as const;
        if (error.message === t('prototype.milestoneInvalid', { milestone: name, reason: t(key) }))
          return refused('prototype.milestoneInvalid', { milestone: name, reason: key });
      }
  return refused('prototype.milestoneInvalid', { milestone, reason: 'prototype.milestoneSource' });
}

const done = (result: ApprovalResult): Evaluation => ({ result, observed: '' });

/** Everything synchronous: scope, history, local policy, source predicates and observations. */
export function evaluate(request: ApprovalRequest, now: Date, reads: ApprovalReads): Evaluation {
  const read = scoped(reads, request);
  const { purpose, scope, root } = request;
  const change = 'change' in scope ? scope.change : undefined;
  let milestone = 'milestone' in scope ? scope.milestone : 'M-NNN';
  try {
    if (change !== undefined) {
      const found = changeScope(request, change, read);
      if (typeof found !== 'string') return done(found);
      milestone = found;
    } else if (!scopeAllowed(purpose, scope)) return done(refused('prototype.chooseMilestone'));
    const policy = rulesOf(request, read);
    if (!policy) return done(refused('approvals.config'));
    const context = read('context', () => milestoneContext(root));
    const { record, memberships } = read(`versions:${milestone}`, () =>
      readMilestoneVersions(root, milestone, request.ref, context),
    );
    const history: MilestoneHistory = Object.freeze({ milestone, record });
    // The cached observation holds only facts every row shares; rules depend on purpose and mode.
    const observed = JSON.stringify({
      history,
      purpose,
      inputs: observe(request, milestone, read),
      rules: policy,
    });
    if (purpose === 'history')
      return { result: Object.freeze({ kind: 'history', history }), observed };
    if (purpose === 'record' || purpose === 'sign')
      return { ...write(request, history, policy.prototype, now, read, context), observed };
    return { ...use(request, history, memberships, change, policy, now, read), observed };
  } catch (error) {
    return done(refusalOf(error, milestone));
  }
}

/** The change's milestone key, or the whole result for a change the purpose can't use that way. */
function changeScope(
  request: ApprovalRequest,
  change: string,
  read: Read,
): string | ApprovalResult {
  if (!/^C-\d{3,}$/.test(change)) return refused('prototype.unknown', { change });
  const found = read(`header:${change}`, () => headerKey(request, change, read));
  // The pinned ref and the checkout disagree on the change's milestone.
  if (found === null) return CHANGED;
  // No milestone: a change that never had one keeps its legacy path, unchanged; one a
  // milestone record still covers left that milestone, and its approval stays history only.
  if (!found) {
    const left = read(`left:${change}`, () => leftMilestone(request, change, read));
    return left && request.purpose !== 'history' ? left : Object.freeze({ kind: 'legacy', change });
  }
  return scopeAllowed(request.purpose, request.scope)
    ? found
    : refused('prototype.milestoneNext', { change, milestone: found });
}

/** Today's local rules for this row's purpose; history needs none and a host decides its own. */
function rulesOf(request: ApprovalRequest, read: Read): Rules | undefined {
  if (request.authority.mode !== 'local' || request.purpose === 'history') return {};
  const merge = request.purpose === 'merge';
  try {
    return read(`rule:${merge}`, () => ({
      prototype: approvalRule(request.root, 'prototype'),
      ...(merge ? { merge: approvalRule(request.root, 'merge') } : {}),
    }));
  } catch {
    return;
  }
}

/** One folder listing per request: every row of a resolution shares it. */
function listedOnce(root: string, ref?: string): PlanSource {
  const source = planSource(root, ref);
  const listed = new Map<string, string[]>();
  return {
    ...source,
    files: (path) => listed.get(path) ?? listed.set(path, source.files(path)).get(path) ?? [],
  };
}

/** The checkout's key; `null` when the pinned ref (if the adapter chose one) names another. */
function headerKey(request: ApprovalRequest, change: string, read: Read) {
  const live = changeMilestone(
    read('plan', () => listedOnce(request.root)),
    change,
  );
  if (!request.ref) return live;
  const pinned = read('pinned-plan', () => listedOnce(request.root, request.ref));
  return changeMilestone(pinned, change) === live ? live : null;
}

/**
 * The refusal for a change without a header that a milestone record (the checkout's or the pinned
 * ref's) still covers; a record that cannot be read cannot prove it doesn't, so it refuses too.
 */
function leftMilestone(request: ApprovalRequest, change: string, read: Read) {
  const sources = [read('plan', () => listedOnce(request.root))];
  if (request.ref) sources.push(read('pinned-plan', () => listedOnce(request.root, request.ref)));
  for (const source of sources)
    for (const file of source.files(RECORDS).filter((path) => /\.json$/i.test(path))) {
      let record: MilestonePrototypeVersions;
      try {
        record = milestonePrototypeVersionsSchema.parse(milestoneJson(source.read(file)));
      } catch {
        const milestone = /M-\d{3}/.exec(file.slice(RECORDS.length))?.[0] ?? 'M-NNN';
        return refused('prototype.milestoneInvalid', {
          milestone,
          reason: 'prototype.milestoneRecord',
        });
      }
      if (record.versions.some((version) => version.covers.includes(change)))
        return refused('prototype.historyOnly', { change, milestone: record.milestone });
    }
}

/** Tips and the live plan and record bytes: finish compares them (and the row's rules) again. */
function observe(request: ApprovalRequest, milestone: string, read: Read) {
  return read(`observe:${milestone}`, () => {
    const { root } = request;
    const hash = createHash('sha256');
    const changes = planSource(root).files('plan/changes').sort();
    for (const path of [
      'plan/roadmap.md',
      'plan/approvals.md',
      'plan/agents.md',
      recordPath(milestone),
      ...changes,
    ]) {
      const file = join(root, path);
      hash.update(`${path}\0${existsSync(file) ? readFileSync(file).toString('base64') : '-'}\0`);
    }
    return { files: hash.digest('hex'), tips: heads(request, read) };
  });
}

const RECORDS = 'prototype/versions/milestones';
const recordPath = (milestone: string) => `${RECORDS}/${milestone}.json`;

/**
 * The candidate tree or commit an effect will publish holds exactly the authorized record bytes,
 * or, without a write, the record as it is on disk now.
 */
export function treeHolds(
  request: ApprovalRequest,
  milestone: string,
  tree: string,
  bytes: string | undefined,
): boolean {
  try {
    const path = recordPath(milestone);
    const wanted = bytes ?? readFileSync(join(request.root, path), 'utf8');
    const found = milestoneGit(request.root, ['cat-file', 'blob', `${tree}:./${path}`]);
    return found.toString('utf8') === wanted;
  } catch {
    return false;
  }
}
