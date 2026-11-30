export type Kind = 'command' | 'file' | 'setup' | 'secret' | 'unknown';
export type Operation = { id: string; kind: Kind; target: string };
export type Store = {
  operation: Operation;
  status: 'refused' | 'retrying' | 'succeeded' | 'skipped';
  attempt: number;
  retried: Operation | null;
};
export type Action =
  | { type: 'retry'; id: string }
  | { type: 'continue'; id: string }
  | { type: 'result'; id: string; attempt: number; ok: boolean };

export const retryAllowed = (s: Store) =>
  s.operation.kind === 'command' || s.operation.kind === 'setup';

/** Synthetic results only. This module has no permission or process adapter. */
export function act(s: Store, a: Action): Store {
  if (a.id !== s.operation.id) return s;
  if (a.type === 'retry') {
    if (s.status !== 'refused' || !retryAllowed(s)) return s;
    return {
      ...s,
      status: 'retrying',
      attempt: s.attempt + 1,
      retried: { ...s.operation },
    };
  }
  if (a.type === 'continue') return s.status === 'refused' ? { ...s, status: 'skipped' } : s;
  if (s.status !== 'retrying' || a.attempt !== s.attempt) return s;
  return { ...s, status: a.ok ? 'succeeded' : 'refused' };
}
