// What the generation screens show (the `generation` feature): runs, their items' checks and AI QA,
// and a version's provenance. View props only; the screens map the generation routes onto them.
import type { ContentSetState } from '@buffcore/contracts/content';

/** Where a run is: waiting for the worker, working, done (its set went to review), or stopped. */
export type RunStatus = 'queued' | 'running' | 'done' | 'cancelled' | 'failed';

/**
 * How an item came through: still working, passed on its first try, passed after regenerating, or
 * flagged (it failed its last try; a person reads why before approving it). `unchecked`: its run
 * stopped before checking it.
 */
export type QaResult = 'working' | 'passed' | 'regenerated' | 'flagged' | 'unchecked';

/** One code check on an item's last try: its code, and why it failed (nothing when it passed). */
export interface CheckResult {
  code: string;
  reason?: string;
}

/** Why one try failed, from a code check or AI QA. */
export interface TryReason {
  /** Which try, from 1. */
  attempt: number;
  text: string;
}

/** An item's checks and AI QA, over its tries (at most three: the first and two regenerations). */
export interface ItemQa {
  result: QaResult;
  /** Tries so far, 1 to 3. */
  attempts: number;
  /** The code checks on the last try. */
  checks: readonly CheckResult[];
  /** Why each failed try failed, oldest first. */
  reasons: readonly TryReason[];
  /** What its AI calls cost, in millionths of a US dollar. */
  costMicro: number;
  /** The reviewer's note, while an item sent back from review regenerates. */
  note?: string;
}

/** A run in the list of runs. */
export interface RunRow {
  id: string;
  displayId: string;
  /** The content kind it generates. */
  kind: string;
  /** The purpose that generates it: `content.generate.<kind>`. */
  purpose: string;
  setTitle: string;
  status: RunStatus;
  itemCount: number;
  flaggedCount: number;
  /** What it has cost so far, in millionths of a US dollar. */
  costMicro: number;
  startedBy: string;
  startedAt: string;
}

/** One item a run wrote. */
export interface RunItem {
  itemId: string;
  key: string;
  qa: ItemQa;
  /**
   * Sent back from review: the later run (its display ID) that regenerated it, whose checks and
   * tries it now has. This run's cost on it stays this run's.
   */
  movedTo?: string;
}

/** A run with its items. */
export interface RunDetail extends RunRow {
  setId: string;
  /** Where its set is now: a done run's set may since be published, sent back or rolled back. */
  setState: ContentSetState;
  /** What the run was started with: the kind's input, as JSON. */
  input: unknown;
  /** The estimate it was started with, in millionths of a US dollar; null when there was none. */
  estimateMicro: number | null;
  endedAt: string | null;
  /** Why a failed run stopped. */
  error: string | null;
  items: readonly RunItem[];
}

/** What a run will likely cost and take, from the purposes' recent calls. */
export interface RunEstimate {
  costMicro: number;
  seconds: number;
  /** How many recent calls it comes from. */
  calls: number;
}

/** A content kind a run can generate, and the purpose that generates it. */
export interface RunKind {
  kind: string;
  purpose: string;
}

/** A profile version that generated or checked a version. */
export interface ProfileUsed {
  purpose: string;
  version: number;
  provider: string;
  model: string;
}

/**
 * Where a version came from: who or which run made it, the profiles that generated and checked it,
 * its checks and AI QA, whether a person edited it, and who approved its set.
 */
export interface Provenance {
  key: string;
  versionNo: number;
  createdBy: string;
  createdAt: string;
  editedByHand: boolean;
  /** The run that wrote it; null for a version a person wrote. */
  run: Pick<RunRow, 'id' | 'displayId'> | null;
  profiles: readonly ProfileUsed[];
  qa: ItemQa | null;
  set: { title: string; displayId: string } | null;
  approvedBy: string | null;
  publishedAt: string | null;
}
