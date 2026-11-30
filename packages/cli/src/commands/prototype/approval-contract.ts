import type {
  Approval,
  MilestonePrototypeVersions,
  Signature,
} from '@buffcore/contracts/approvals';
import type { en as rules } from '../approval-rules.en.ts';
import type { en as authority } from '../ui/approval-authority.en.ts';
import type { en } from './messages.en.ts';

/** Why a door asks. Only `sign` may submit a vote; every other purpose only reads or checks. */
export const APPROVAL_PURPOSES = [
  'history',
  'record',
  'sign',
  'build',
  'data',
  'merge',
  'attribution',
] as const;
export type ApprovalPurpose = (typeof APPROVAL_PURPOSES)[number];

/** A change (C-NNN) or a milestone (M-NNN); the two are never interchangeable. */
export type ApprovalScope = Readonly<{ change: string } | { milestone: string }>;

/** The exact thing approved: its scope key, version, source commit and `<report>:<data>:<design>`. */
export type ExpectedArtifact = Readonly<{
  kind: 'prototype';
  scope: ApprovalScope;
  version: number;
  commit: string;
  fingerprint: string;
}>;

/** One answer from the host. `approval: null` is pending, never approved. */
export type AuthorityAnswer =
  | Readonly<{ allowed: false; code: string }>
  | Readonly<{ allowed: true; approval: Approval | null }>;

/**
 * The injected host door. `approve` submits one vote; `check` only reads the host's answer.
 * One port speaks for one signed-in person: a repeated sign through the same port and artifact
 * reuses its one vote while the answer is fresh, so a port is never shared between people.
 */
export type AuthorityPort = (
  input: Readonly<{
    artifact: ExpectedArtifact;
    action: 'approve' | 'check';
    agent?: string;
    signal: AbortSignal;
  }>,
) => Promise<AuthorityAnswer>;

/** Who signs: Git's email or the signed-in person; `role` only from a signed-in host; `agent` on Auto. */
export type Signer = Readonly<{ by: string; role?: string; agent?: string }>;

/** Local: repository rules, with identity from Git or a signed-in host. Hosted: the port alone. */
export type ApprovalAuthority = Readonly<
  { mode: 'local'; signer?: Signer } | { mode: 'hosted'; port: AuthorityPort; agent?: string }
>;

/** Exact bytes of a proposed write: the record as read (null when new) and as it would be saved. */
export type CandidateRecord = Readonly<{ base: string | null; bytes: string }>;

/** Record: the full passing snapshot the adapter captured, by its source commit and fingerprints. */
export type ReviewProof = Readonly<{
  commit: string;
  report: string;
  data: string;
  design: string;
}>;

export type ApprovalRequest = Readonly<{
  purpose: ApprovalPurpose;
  scope: ApprovalScope;
  /** The product root of the checkout the adapter acts in. */
  root: string;
  /** The trusted exact main or branch ref the adapter chose; omitted reads the checkout. */
  ref?: string;
  authority: ApprovalAuthority;
  /** Every continuation names what it saw first; the first read may omit it. Sign requires it. */
  expected?: ExpectedArtifact;
  /** Record and sign only: the reviewed candidate bytes. */
  candidate?: CandidateRecord;
  /** Record only: the snapshot the new version must name exactly. */
  proof?: ReviewProof;
  now?: () => Date;
}>;

/** A closed sentence key and its values; never raw error text. */
export type RefusalSentence = Readonly<{
  key: keyof typeof en | keyof typeof authority | keyof typeof rules;
  values?: Readonly<Record<string, string>>;
}>;

export type MilestoneHistory = Readonly<{
  milestone: string;
  record: Readonly<MilestonePrototypeVersions>;
}>;

/**
 * Only `granted` is permission, and only for the purpose and artifact it names.
 * `legacy`: the change names no milestone, so the caller keeps its legacy path unchanged.
 * `partial`: signatures are below the rule; a sign may still save its one signature (`write`).
 */
export type ApprovalResult =
  | Readonly<{ kind: 'refused'; sentence: RefusalSentence }>
  | Readonly<{ kind: 'legacy'; change: string }>
  | Readonly<{ kind: 'history'; history: MilestoneHistory }>
  | Readonly<{
      kind: 'partial';
      history: MilestoneHistory;
      artifact: ExpectedArtifact;
      write?: CandidateRecord;
    }>
  | Readonly<{
      kind: 'granted';
      purpose: ApprovalPurpose;
      history: MilestoneHistory;
      artifact: ExpectedArtifact;
      signatures: readonly Signature[];
      /** Record and sign: the exact authorized bytes and the base they replace. */
      write?: CandidateRecord;
    }>;

/** A request-owned preparation. Its observations live only in memory, never on disk or a wire. */
export type PreparedApproval = Readonly<{ request: ApprovalRequest; result: ApprovalResult }>;

/**
 * What the effect is about to do: the record bytes it will save, if any, and the candidate tree
 * or commit it will publish, whose milestone record must be exactly those bytes (or, without a
 * write, the record as it is now).
 */
export type ApprovalOperation = Readonly<{ bytes?: string; tree?: string }>;

/** The synchronous check immediately before an effect: the same result, or a scope-changed refusal. */
export type CurrentCheck = (
  prepared: PreparedApproval,
  operation?: ApprovalOperation,
) => ApprovalResult;
