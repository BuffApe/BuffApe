import type { ApprovalRule, MilestonePrototypeVersion } from '@buffcore/contracts/approvals';
import { shownFiles, UNSHOWN } from '../shown-files.ts';
import { meetsFull } from './ai-approval.ts';
import type {
  ApprovalRequest,
  ApprovalResult,
  CandidateRecord,
  ExpectedArtifact,
  MilestoneHistory,
  RefusalSentence,
} from './approval-contract.ts';
import { locale, t } from './messages.ts';
import { milestoneGitText, requireSource } from './milestone-git.ts';
import { historyMembers } from './milestone-history.ts';
import {
  type MilestoneMembership,
  planSource,
  readMilestoneMembership,
} from './milestone-membership.ts';
import { artifactOf, completed, sameArtifact } from './milestone-policy.ts';
import {
  type InputCache,
  type InputVerdict,
  inputsUnchanged,
  MAX_FILES,
} from './milestone-source.ts';
import { versionSnapshot } from './version-snapshot.ts';

type Blocked = Extract<InputVerdict, object>['blocked'];

/** A name as a refusal shows it: no control or format characters, at most 120 characters. */
const shownName = (file: string) => {
  const name = file.replace(UNSHOWN, '');
  return name.length > 120 ? `${name.slice(0, 119)}…` : name;
};

/**
 * The refusal's values for the files that blocked R2's scan: `file`, the first, and by reason
 * (`disk`, `outside`, `unread`) the names as shown-files.ts lists them (ten, quoted, in the
 * locale's list form, then how many more), or `none`.
 */
export function blockedValues(blocked: Blocked): Record<'file' | Blocked[number]['why'], string> {
  const values = { file: shownName(blocked[0]?.file ?? ''), disk: '', outside: '', unread: '' };
  const more = (count: number) => t('prototype.moreFiles', { count });
  for (const why of ['disk', 'outside', 'unread'] as const) {
    const files = blocked.filter((entry) => entry.why === why).map(({ file }) => shownName(file));
    values[why] = files.length ? shownFiles(files, locale(), more) : 'none';
  }
  return values;
}

/** Private grant helpers of final-approval: reads, results and the use decision. */
/** Request-owned reads, shared by the rows of one resolution and never across uses. */
export type ApprovalReads = Map<string, unknown>;
export const approvalReads = (): ApprovalReads => new Map();
/** A reader bound to one root and ref: no cached read crosses checkouts or refs. */
export type Read = <T>(key: string, read: () => T) => T;
export const scoped =
  (reads: ApprovalReads, request: ApprovalRequest): Read =>
  <T>(key: string, read: () => T): T => {
    const bound = JSON.stringify([request.root, request.ref ?? null, key]);
    if (!reads.has(bound)) reads.set(bound, read());
    return reads.get(bound) as T;
  };

/** `ask`: artifacts for the host, newest first. `observed`: every input the decision read. */
export type Evaluation = Readonly<{
  result?: ApprovalResult;
  ask?: readonly ExpectedArtifact[];
  observed: string;
}>;

export const refused = (
  key: RefusalSentence['key'],
  values?: Record<string, string>,
): ApprovalResult =>
  Object.freeze({
    kind: 'refused',
    sentence: Object.freeze({ key, ...(values ? { values } : {}) }),
  });
export const CHANGED = refused('prototype.scopeChanged');
export const UNAVAILABLE = refused('prototype.inputsUnavailable');
/** The scan's file limit as the locale writes a number. */
const limit = () => new Intl.NumberFormat(locale()).format(MAX_FILES);

export const granted = (
  purpose: ApprovalRequest['purpose'],
  history: MilestoneHistory,
  artifact: ExpectedArtifact,
  version: MilestonePrototypeVersion,
  write?: CandidateRecord,
): ApprovalResult =>
  Object.freeze({
    kind: 'granted',
    purpose,
    history,
    artifact,
    signatures: Object.freeze([...(version.approval?.signatures ?? [])]),
    ...(write ? { write } : {}),
  });

/** The checkout's commit and, when the adapter pinned one, the ref's: every walk covers both. */
export function heads(request: ApprovalRequest, read: Read): string[] {
  const head = read('head', () =>
    milestoneGitText(request.root, ['rev-parse', '--verify', 'HEAD^{commit}']),
  );
  if (!request.ref) return [head];
  const tip = read('tip', () =>
    milestoneGitText(request.root, [
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${request.ref}^{commit}`,
    ]),
  );
  return [...new Set([head, tip])];
}

/** The live checkout's membership and, with a pinned ref, the ref's: a grant needs both. */
export const memberships = (request: ApprovalRequest, milestone: string, read: Read) => [
  read(`live:${milestone}`, () => readMilestoneMembership(planSource(request.root), milestone)),
  ...(request.ref
    ? [
        read(`pinned:${milestone}`, () =>
          readMilestoneMembership(planSource(request.root, request.ref), milestone),
        ),
      ]
    : []),
];

/** Today's local rules: the prototype rule, and for a merge the merge rule where present. */
export type Rules = Readonly<{ prototype?: ApprovalRule; merge?: ApprovalRule }>;

/** The newest eligible completed version: covered, unchanged brief and membership, R2 inputs held. */
export function use(
  request: ApprovalRequest,
  history: MilestoneHistory,
  frozen: MilestoneMembership[],
  change: string | undefined,
  rules: Rules,
  now: Date,
  read: Read,
): Partial<Evaluation> {
  const { authority, expected, purpose } = request;
  const rule = rules.prototype;
  const { milestone, record } = history;
  const lives = memberships(request, milestone, read);
  const eligible: MilestonePrototypeVersion[] = [];
  let reason = change
    ? refused('prototype.milestoneNext', { change, milestone })
    : refused('prototype.fullSnapshot');
  // Inputs that can't be read outrank a revision as the reason.
  let unread = false;
  for (let index = record.versions.length - 1; index >= 0; index--) {
    const version = record.versions[index] as MilestonePrototypeVersion;
    const state = versionState(request, history, index, frozen[index], lives, change, read);
    if (typeof state === 'object') {
      reason = state;
      unread = true;
    } else if (state === 'revision' && !unread) reason = refused('prototype.fullSnapshot');
    if (state !== 'eligible') continue;
    // S4: a milestone's approval takes only a version whose report drew every scene in full.
    if (
      purpose === 'sign' &&
      !read(`full:${version.commit}`, () => fullReport(root(request), version))
    ) {
      reason = refused('prototype.milestoneFull');
      continue;
    }
    // Additions alone keep only an already completed grant; a partial version needs its exact set.
    const exact = lives.every(
      (live) => JSON.stringify(live.covers) === JSON.stringify(frozen[index]?.covers),
    );
    const done = authority.mode === 'local' && completed(version.approval, now, rule);
    if (exact || authority.mode === 'hosted' || done) eligible.push(version);
    // Locally the newest completed eligible version is the grant; older ones need no reading.
    if (done) break;
  }
  const artifacts = eligible.map((version) => artifactOf(milestone, version));
  if (expected && !artifacts.some((artifact) => sameArtifact(expected, artifact)))
    return { result: CHANGED };
  if (authority.mode === 'hosted')
    return artifacts.length ? { ask: artifacts } : { result: reason };
  const done = eligible.find((version) => completed(version.approval, now, rule));
  // A merge needs the prototype grant and, where the repository has one, its merge rule too.
  if (done && purpose === 'merge' && rules.merge && !completed(done.approval, now, rules.merge))
    return { result: refused('prototype.mergeRuleUnmet') };
  if (done) return { result: granted(purpose, history, artifactOf(milestone, done), done) };
  // Only the newest version can be waiting for signatures; an older unfinished one is history.
  const newest = eligible[0] === record.versions.at(-1) ? eligible[0] : undefined;
  return {
    result: newest
      ? Object.freeze({ kind: 'partial', history, artifact: artifactOf(milestone, newest) })
      : reason,
  };
}

/**
 * Covered, unchanged brief and membership since its source (to every head), and R2 inputs held;
 * inputs that can't be read are the refusal naming why.
 */
function versionState(
  request: ApprovalRequest,
  history: MilestoneHistory,
  index: number,
  frozen: MilestoneMembership | undefined,
  lives: MilestoneMembership[],
  change: string | undefined,
  read: Read,
): 'skip' | 'revision' | 'eligible' | ApprovalResult {
  const { root } = request;
  const { milestone, record } = history;
  const version = record.versions[index] as MilestonePrototypeVersion;
  if (!frozen) return 'skip';
  const wanted = change ? [change] : frozen.covers;
  for (const live of lives) {
    if (!wanted.every((id) => frozen.covers.includes(id) && sameBrief(frozen, live, id)))
      return 'skip';
    if (!frozen.covers.every((id) => live.covers.includes(id))) return 'skip';
  }
  const tips = heads(request, read);
  for (const head of tips) {
    const kept = read(`history:${milestone}:${version.commit}:${head}`, () => {
      try {
        requireSource(root, version.commit, head);
      } catch {
        return new Set<string>();
      }
      return historyMembers(root, milestone, version.commit, head, frozen, true);
    });
    if (!wanted.every((id) => kept.has(id))) return 'skip';
  }
  const cache = read('inputs', (): InputCache => new Map());
  const newer = record.versions.slice(index + 1).map((entry) => entry.commit);
  const trees = [undefined, ...(request.ref ? tips.slice(1) : []), ...newer];
  const verdicts = trees.map((to) =>
    read(`r2:${version.commit}:${to ?? ''}`, () =>
      inputsUnchanged(root, version.commit, to, cache),
    ),
  );
  for (const verdict of verdicts)
    if (typeof verdict === 'object')
      return refused('prototype.inputsResolver', blockedValues(verdict.blocked));
  if (verdicts.includes('large')) return refused('prototype.inputsLarge', { limit: limit() });
  if (verdicts.includes('unavailable')) return UNAVAILABLE;
  return verdicts.includes('revision') ? 'revision' : 'eligible';
}

/** Whether the version's own report drew every scene in the full matrix (read errors: no). */
function fullReport(rootPath: string, version: MilestonePrototypeVersion): boolean {
  try {
    return meetsFull(versionSnapshot(rootPath, version.commit, version).report);
  } catch {
    return false;
  }
}
const root = (request: ApprovalRequest) => request.root;

const sameBrief = (frozen: MilestoneMembership, live: MilestoneMembership, id: string) => {
  const before = frozen.members.find((entry) => entry.change.id === id);
  const after = live.members.find((entry) => entry.change.id === id);
  return !!before && before.change.file === after?.change.file && before.text === after.text;
};
