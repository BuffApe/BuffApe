import type { CommandRun } from '../../../../../packages/admin-shell/src/workbench/types.ts';

// Synthetic inputs only. Snapshot facts mirror FU28's SnapshotGate (commit + state).
// No reader, runner, approval writer or deploy callback belongs in this drawing.
export type Proof = { commit: string; state: CommandRun['state'] };
export interface Store {
  destination: string;
  address: string;
  main: string;
  checks?: Proof;
  snapshot?: Proof;
  right: boolean;
  reviewed?: { destination: string; address: string };
  decided: boolean;
}
export type Action =
  | { type: 'destination' | 'address'; value: string }
  | { type: 'review' }
  | { type: 'decide' };

export function validDestination(value: string) {
  return /^[A-Za-z0-9._@:[\]-]+$/.test(value.trim()) && !value.trim().startsWith('-');
}
export function validAddress(value: string) {
  const address = value.trim();
  return (
    address.length <= 253 &&
    address.includes('.') &&
    address.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}
export function prerequisites(s: Store) {
  const destination = s.destination.trim();
  const address = s.address.trim();
  return [
    { key: 'right', reason: s.right ? 'passed' : 'right' },
    { key: 'destination', reason: validDestination(destination) ? 'passed' : 'destination' },
    { key: 'address', reason: !address ? 'missing' : validAddress(address) ? 'passed' : 'invalid' },
    {
      key: 'checks',
      reason:
        !s.checks || s.checks.commit !== s.main
          ? 'unknown'
          : s.checks.state === 'passed'
            ? 'passed'
            : s.checks.state === 'failed'
              ? 'failed'
              : 'running',
    },
    {
      key: 'snapshot',
      reason:
        !s.snapshot || s.snapshot.commit !== s.main
          ? 'owed'
          : s.snapshot.state === 'passed'
            ? 'passed'
            : s.snapshot.state === 'failed'
              ? 'snapshotFailed'
              : 'snapshotRunning',
    },
    {
      key: 'review',
      reason:
        s.reviewed?.destination === destination && s.reviewed.address === address
          ? 'passed'
          : 'review',
    },
  ] as const;
}
export function firstReason(s: Store) {
  return prerequisites(s).find((p) => p.reason !== 'passed')?.reason;
}
export function act(s: Store, a: Action): Store {
  if (a.type === 'destination' || a.type === 'address')
    return { ...s, [a.type]: a.value, reviewed: undefined, decided: false };
  if (a.type === 'review')
    return validDestination(s.destination) && validAddress(s.address)
      ? {
          ...s,
          reviewed: { destination: s.destination.trim(), address: s.address.trim() },
          decided: false,
        }
      : s;
  return firstReason(s) || s.decided ? s : { ...s, decided: true };
}
