import type { Store } from './store.ts';

export const states = [
  'destination-only',
  'missing-address',
  'invalid-address',
  'checks-unknown',
  'checks-failed',
  'snapshot-owed',
  'snapshot-failed',
  'ready',
  'no-right',
  'address-changed',
] as const;
export type SavedState = (typeof states)[number];
export function seed(state: SavedState): Store {
  const main = 'a'.repeat(40);
  const s: Store = {
    destination: 'notes-demo',
    address: 'notes.example.test',
    main,
    checks: { commit: main, state: 'passed' },
    snapshot: { commit: main, state: 'passed' },
    right: true,
    reviewed: { destination: 'notes-demo', address: 'notes.example.test' },
    decided: false,
  };
  switch (state) {
    case 'destination-only':
      return { ...s, address: '', checks: undefined, snapshot: undefined, reviewed: undefined };
    case 'missing-address':
      return { ...s, address: '', reviewed: undefined };
    case 'invalid-address':
      return { ...s, address: 'https://not a domain/', reviewed: undefined };
    case 'checks-unknown':
      return { ...s, checks: undefined };
    case 'checks-failed':
      return { ...s, checks: { commit: main, state: 'failed' } };
    case 'snapshot-owed':
      return { ...s, snapshot: { commit: 'b'.repeat(40), state: 'passed' } };
    case 'snapshot-failed':
      return { ...s, snapshot: { commit: main, state: 'failed' } };
    case 'no-right':
      return { ...s, right: false };
    case 'address-changed':
      return { ...s, address: 'new-notes.example.test', reviewed: undefined };
    default:
      return s;
  }
}
