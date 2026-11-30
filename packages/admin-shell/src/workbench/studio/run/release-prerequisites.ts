import type { CommandRun, Runs, ServerForm } from '../../types.ts';

export type ReleaseProof = { commit: string; state: CommandRun['state'] | 'unknown' };
export interface ReleaseFacts {
  runs: Runs;
  main?: string;
  /** False when main holds no prototype scenes, so no snapshot proof is owed (FU28). */
  required?: boolean;
  checks?: ReleaseProof;
  snapshot?: ReleaseProof;
}

/** Match the command's destination syntax. The server remains authoritative. */
export function validDestination(value: string) {
  return /^[A-Za-z0-9._@:[\]-]+$/.test(value.trim()) && !value.trim().startsWith('-');
}

export function validAddress(server: ServerForm) {
  const value = server.address.trim();
  if (!value || value.length > 253) return false;
  if (server.addressKind === 'network' && value.includes(':')) {
    if (!/^[\da-f:.]+$/i.test(value)) return false;
    try {
      return new URL(`http://[${value}]/`).hostname.startsWith('[');
    } catch {
      return false;
    }
  }
  const labels = value.split('.');
  if (labels.every((label) => /^\d+$/.test(label)))
    return (
      server.addressKind === 'network' &&
      labels.length === 4 &&
      labels.every((v) => Number(v) <= 255)
    );
  return (
    (server.addressKind === 'network' || labels.length > 1) &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

/** All three choices are reviewed together; even whitespace edits require a fresh review. */
export const formKey = (server: ServerForm) => JSON.stringify(server);

/** A prerequisite that blocks nothing: proven, or not owed for this main commit. */
export const settled = (reason: string) => reason === 'passed' || reason === 'notRequired';

export function releasePrerequisites(
  facts: ReleaseFacts,
  server: ServerForm,
  right: boolean,
  reviewed: boolean,
) {
  const proofState = (proof: ReleaseProof | undefined) =>
    facts.main && proof?.commit === facts.main ? proof.state : undefined;
  const notRequired = facts.required === false;
  const checks = proofState(facts.checks);
  // The release fact's proof is bound to main by the server on each poll. Its `unknown` (missing,
  // stale or another commit's proof) means a snapshot is owed, never that one failed. Without the
  // fact (an older server) the post-merge run is the only evidence; ordinary runs never are.
  const proven = facts.snapshot ? proofState(facts.snapshot) : facts.runs['post-merge']?.state;
  const snapshot = proven === 'unknown' ? undefined : proven;
  return [
    { key: 'right', reason: right ? 'passed' : 'right' },
    { key: 'destination', reason: validDestination(server.destination) ? 'passed' : 'destination' },
    {
      key: 'address',
      reason: !server.address.trim() ? 'missing' : validAddress(server) ? 'passed' : 'invalid',
    },
    { key: 'checks', reason: notRequired ? 'notRequired' : (checks ?? 'unknown') },
    {
      key: 'snapshot',
      reason: notRequired
        ? 'notRequired'
        : snapshot === 'failed'
          ? 'snapshotFailed'
          : snapshot === 'running'
            ? 'snapshotRunning'
            : (snapshot ?? 'owed'),
    },
    { key: 'review', reason: reviewed ? 'passed' : 'review' },
  ] as const;
}

export type Prerequisite = ReturnType<typeof releasePrerequisites>[number];
