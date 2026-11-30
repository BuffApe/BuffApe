import { act, type Kind, type Store } from './store.ts';
export const states = [
  'command',
  'file',
  'setup',
  'secret',
  'unknown',
  'retrying',
  'succeeded',
  'skipped',
] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  const kind: Kind = states.slice(0, 5).includes(state) ? (state as Kind) : 'command';
  const s: Store = {
    operation: {
      id: `sample-${kind}`,
      kind,
      target:
        kind === 'secret'
          ? '[redacted]'
          : kind === 'file'
            ? 'design/components/Welcome.tsx'
            : kind === 'unknown'
              ? 'design/welcome.md'
              : 'pnpm ape prototype data --json',
    },
    status: 'refused',
    attempt: 0,
    retried: null,
  };
  if (state === 'skipped') return act(s, { type: 'continue', id: s.operation.id });
  if (state === 'retrying' || state === 'succeeded') {
    const pending = act(s, { type: 'retry', id: s.operation.id });
    return state === 'retrying'
      ? pending
      : act(pending, {
          type: 'result',
          id: s.operation.id,
          attempt: pending.attempt,
          ok: true,
        });
  }
  return s;
}
