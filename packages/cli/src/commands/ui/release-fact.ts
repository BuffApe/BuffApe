import type { ReleaseFact, SafeDiagnostics } from '@buffcore/contracts/workbench';
import type { DiagnosticRun, StoredRuns } from './snapshot-diagnostics.ts';
import { type EvidenceRead, readSnapshotEvidence } from './snapshot-diagnostics-evidence.ts';
import { type SnapshotTarget, snapshotProblem, snapshotTarget } from './snapshot-evidence.ts';
import { snapshotFailure } from './snapshot-problems.ts';
import { snapshotFilesAsync, snapshotTargetAsync } from './snapshot-target-async.ts';

/** What main's commit and the evidence files say; read once, then shown with the live runs. */
export type ReleaseProof =
  | { target: SnapshotTarget; problem?: SafeDiagnostics; saved?: EvidenceRead }
  | { unread: true };

// No run text to hide: the empty failure never needs the checkout's settings.
const empty = (root: string) => snapshotFailure(root, [], { redact: (text) => text });

function proofOf(target: SnapshotTarget, problem?: SafeDiagnostics, saved?: EvidenceRead) {
  return { target, ...(problem ? { problem, saved } : {}) } as ReleaseProof;
}

/** The synchronous read, for the gates that wait for it. */
export function readReleaseProof(root: string): ReleaseProof {
  try {
    const target = snapshotTarget(root);
    if (!target.required) return { target };
    const problem = snapshotProblem(target);
    return proofOf(target, problem, problem ? readSnapshotEvidence(target.root) : undefined);
  } catch {
    return { unread: true };
  }
}

/** The same read without blocking the event loop, for the studio's cached facts. */
export async function readReleaseProofAsync(root: string): Promise<ReleaseProof> {
  try {
    const target = await snapshotTargetAsync(root);
    if (!target.required) return { target };
    const files = await snapshotFilesAsync(target.root).catch(() => undefined);
    const problem = files ? snapshotProblem(target, files) : empty(target.root);
    const saved = problem ? readSnapshotEvidence(target.root, files?.evidence ?? '') : undefined;
    return proofOf(target, problem, saved);
  } catch {
    return { unread: true };
  }
}

/** The proof shown with the runner's current runs. */
export function releaseFacts(
  root: string,
  runs: StoredRuns,
  proof: ReleaseProof,
): { run?: DiagnosticRun; release?: ReleaseFact } {
  if ('unread' in proof) return { run: { state: 'failed', diagnostics: empty(root) } };
  const { target, problem, saved } = proof;
  const base = { commit: target.commit, required: target.required };
  // Cached runner results never substitute for commit-bound evidence.
  if (!target.required) return { release: { ...base, state: 'unknown' } };
  const run = runs[`post-merge:${target.commit}`];
  if (!problem)
    return {
      run: { state: 'passed', diagnostics: empty(root) },
      release: { ...base, state: 'passed' },
    };
  const failed =
    saved?.state === 'record' &&
    saved.evidence.commit === target.commit &&
    saved.evidence.result === 'failed';
  const state = run?.state === 'running' ? 'running' : failed ? 'failed' : 'unknown';
  return {
    run:
      run?.state === 'running'
        ? { state: 'running', diagnostics: problem }
        : { state: 'failed', diagnostics: problem },
    release: { ...base, state },
  };
}

/**
 * FU28's gate facts, read once per state poll and never written: the post-merge run the Release
 * page shows, and main's commit-bound proof for its checks row. The studio's "ready" is a
 * display; the server's release path keeps its own refusal.
 */
export function postMergeFacts(
  root: string,
  runs: StoredRuns,
): { run?: DiagnosticRun; release?: ReleaseFact } {
  return releaseFacts(root, runs, readReleaseProof(root));
}
