import { approvalHolds, approvalSchema, isAiSignature } from '@buffcore/contracts/approvals';
import type {
  ApprovalOperation,
  ApprovalRequest,
  ApprovalResult,
  AuthorityAnswer,
  AuthorityPort,
  ExpectedArtifact,
  MilestoneHistory,
  PreparedApproval,
} from './approval-contract.ts';
import {
  type ApprovalReads,
  approvalReads,
  CHANGED,
  type Evaluation,
  refused,
} from './final-approval-grant.ts';
import { evaluate, treeHolds } from './final-approval-read.ts';
import { sameArtifact } from './milestone-policy.ts';

export { type ApprovalReads, approvalReads } from './final-approval-grant.ts';

/** How long the host may take, and how long its sealed answer may wait for the effect. */
const ASK_TIMEOUT = 10_000;
const ANSWER_AGE = 60_000;

type Sealed = Readonly<{ evaluation: Evaluation; answers: readonly AuthorityAnswer[]; at: number }>;
const sealed = new WeakMap<PreparedApproval, Sealed>();
/** One hosted vote per port and artifact while its answer is fresh: a second sign call reuses it. */
const votes = new WeakMap<
  AuthorityPort,
  Map<string, { at: number; prepared: Promise<PreparedApproval> }>
>();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clock = (request: ApprovalRequest) => (request.now ?? (() => new Date()))();
/** Elapsed time for answer age and the vote window: never the request's own clock. */
const elapsed = () => Date.now();

/** Ask once (sign submits the one vote; others check), then reread everything; any difference refuses. */
export function prepareApproval(
  request: ApprovalRequest,
  reads: ApprovalReads = approvalReads(),
): Promise<PreparedApproval> {
  const frozen = frozenCopy(request);
  const { authority } = frozen;
  if (frozen.purpose !== 'sign' || authority.mode !== 'hosted')
    return prepare(frozen, reads, false);
  const held =
    votes.get(authority.port) ??
    new Map<string, { at: number; prepared: Promise<PreparedApproval> }>();
  votes.set(authority.port, held);
  const key = JSON.stringify([
    frozen.root,
    frozen.ref,
    frozen.scope,
    frozen.expected,
    authority.agent,
  ]);
  const at = elapsed();
  for (const [old, entry] of held) if (at - entry.at > ANSWER_AGE) held.delete(old);
  const vote = held.get(key) ?? { at, prepared: prepare(frozen, reads, false) };
  held.set(key, vote);
  // Only a vote the host took is held; after a refusal the person may ask again at once.
  void vote.prepared.then(({ result }) => {
    if (result.kind !== 'granted' && result.kind !== 'partial') held.delete(key);
  });
  return vote.prepared;
}

/** A frozen copy of the request's data; functions (the port, the clock) stay as given. */
function frozenCopy<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  const copy = Array.isArray(value)
    ? value.map(frozenCopy)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, frozenCopy(item)]));
  return Object.freeze(copy) as T;
}

/** After another await: the same expected artifact, checked afresh and never a second vote. */
export async function refreshApproval(prepared: PreparedApproval): Promise<PreparedApproval> {
  if (!sealed.has(prepared)) return Object.freeze({ request: prepared.request, result: CHANGED });
  const { request, result } = prepared;
  const expected = 'artifact' in result ? result.artifact : request.expected;
  const next = await prepare(
    Object.freeze({ ...request, ...(expected ? { expected } : {}) }),
    approvalReads(),
    true,
  );
  // A refresh never switches kind or artifact: legacy stays legacy, a grant stays that grant.
  return identity(next.result) === identity(result)
    ? next
    : Object.freeze({ request: next.request, result: CHANGED });
}

/** Synchronous, immediately before the effect: the prepared result, or the scope-changed refusal. */
export function finishApproval(
  prepared: PreparedApproval,
  operation: ApprovalOperation = {},
): ApprovalResult {
  return finish(prepared, operation, approvalReads());
}

/** One fresh reread shared by many rows, all in this one synchronous call. */
export const finishApprovals = (rows: readonly PreparedApproval[]): ApprovalResult[] => {
  const reads = approvalReads();
  return rows.map((prepared) => finish(prepared, {}, reads));
};

function finish(prepared: PreparedApproval, operation: ApprovalOperation, reads: ApprovalReads) {
  const seal = sealed.get(prepared);
  if (!seal) return CHANGED;
  if (seal.answers.length && elapsed() - seal.at > ANSWER_AGE) return CHANGED;
  const now = clock(prepared.request);
  const evaluation = evaluate(prepared.request, now, reads);
  if (!same(evaluation, seal.evaluation)) return CHANGED;
  const result = pinned(prepared.request, decide(evaluation, seal.answers, now));
  if (!same(result, prepared.result)) return CHANGED;
  const write = 'write' in result ? result.write?.bytes : undefined;
  if (operation.bytes !== write) return CHANGED;
  if (
    operation.tree !== undefined &&
    'history' in result &&
    !treeHolds(prepared.request, result.history.milestone, operation.tree, write)
  )
    return CHANGED;
  return prepared.result;
}

async function prepare(request: ApprovalRequest, reads: ApprovalReads, refresh: boolean) {
  const first = evaluate(request, clock(request), reads);
  const answers = await ask(request, first, refresh);
  const evaluation = answers.length ? evaluate(request, clock(request), approvalReads()) : first;
  const result = same(evaluation, first)
    ? pinned(request, decide(evaluation, answers, clock(request)))
    : CHANGED;
  const prepared: PreparedApproval = Object.freeze({ request, result });
  sealed.set(prepared, Object.freeze({ evaluation, answers, at: elapsed() }));
  return prepared;
}

async function ask(request: ApprovalRequest, evaluation: Evaluation, refresh: boolean) {
  const { authority } = request;
  const answers: AuthorityAnswer[] = [];
  if (!evaluation.ask || authority.mode !== 'hosted') return answers;
  const action = request.purpose === 'sign' && !refresh ? 'approve' : 'check';
  for (const artifact of evaluation.ask) {
    const answer = await askOnce(authority.port, { artifact, action, agent: authority.agent });
    answers.push(answer);
    if (!answer.allowed || answer.approval) break;
  }
  return answers;
}

/** The host's answer, or a refusal at the deadline even when the port ignores its signal. */
function askOnce(
  port: AuthorityPort,
  input: { artifact: ExpectedArtifact; action: 'approve' | 'check'; agent?: string | undefined },
): Promise<AuthorityAnswer> {
  const failed: AuthorityAnswer = { allowed: false, code: 'approval_authority_error' };
  const controller = new AbortController();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      controller.abort();
      resolve(failed);
    }, ASK_TIMEOUT);
    const { agent, ...rest } = input;
    Promise.resolve()
      .then(() => port({ ...rest, signal: controller.signal, ...(agent ? { agent } : {}) }))
      .then(resolve, () => resolve(failed))
      .finally(() => clearTimeout(timer));
  });
}

/** A continuation names what it saw; any other effective scope or artifact is a scope change. */
function pinned(request: ApprovalRequest, result: ApprovalResult): ApprovalResult {
  const { expected } = request;
  if (!expected || result.kind === 'refused') return result;
  if (result.kind === 'legacy') return CHANGED;
  if (result.kind === 'history' || request.purpose === 'record')
    return same({ milestone: result.history.milestone }, expected.scope) ? result : CHANGED;
  return sameArtifact(expected, result.artifact) ? result : CHANGED;
}

const identity = (result: ApprovalResult) =>
  JSON.stringify([
    result.kind,
    'artifact' in result ? result.artifact : null,
    'change' in result ? result.change : null,
    'history' in result ? result.history.milestone : null,
  ]);

/** A host approval counts only for the artifact asked, with signatures binding that artifact. */
const binds = (answer: AuthorityAnswer, artifact: ExpectedArtifact, now: Date) =>
  answer.allowed &&
  !!answer.approval &&
  approvalSchema.safeParse(answer.approval).success &&
  answer.approval.kind === 'prototype' &&
  answer.approval.signatures.every(
    (s) => s.commit === artifact.commit && s.fingerprint === artifact.fingerprint,
  ) &&
  approvalHolds(answer.approval, now);

function decide(
  evaluation: Evaluation,
  answers: readonly AuthorityAnswer[],
  now: Date,
): ApprovalResult {
  if (evaluation.result) return evaluation.result;
  const { history, purpose } = JSON.parse(evaluation.observed) as {
    history: MilestoneHistory;
    purpose: ApprovalRequest['purpose'];
  };
  for (const [index, answer] of answers.entries()) {
    const artifact = evaluation.ask?.[index];
    if (!artifact) break;
    if (!answer.allowed) return refused('ui.authority.refused');
    // A milestone's approval is a person's: a host's AI signature never grants one (S4).
    if (answer.approval?.signatures.some(isAiSignature)) return refused('ui.authority.refused');
    if (answer.approval && binds(answer, artifact, now))
      return Object.freeze({
        kind: 'granted',
        purpose,
        history,
        artifact,
        signatures: Object.freeze([...answer.approval.signatures]),
      });
  }
  // Only the record's newest version can be waiting for signatures; an older one is history.
  const newest = evaluation.ask?.[0];
  return newest && answers.length && newest.version === history.record.versions.at(-1)?.version
    ? Object.freeze({ kind: 'partial', history, artifact: newest })
    : refused('ui.authority.refused');
}
