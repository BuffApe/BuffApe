export const files = [
  { id: 'theme', path: 'design/theme.ts', kind: 'modify' },
  { id: 'view', path: 'apps/admin/src/screens/BookingSummaryView.tsx', kind: 'add' },
  { id: 'old', path: 'apps/admin/src/screens/OldBookingView.tsx', kind: 'delete' },
] as const;
export const excluded = [
  { path: 'scratch/booking-layout-notes.md', reason: 'scratch' },
  { path: 'scripts/local-calendar-check.ts', reason: 'unrelated' },
] as const;
export type FileId = (typeof files)[number]['id'];
export type State =
  | 'preview'
  | 'reviewed'
  | 'changed'
  | 'saving'
  | 'refused'
  | 'retry'
  | 'unknown'
  | 'stale'
  | 'saved';
export interface Proof {
  fingerprint: string;
  files: FileId[];
}
export interface Store {
  state: State;
  revision: number;
  selected: FileId[];
  reviewed?: Proof;
  saved?: Proof;
  snapshot: string;
  recorded: boolean;
  screen: 'save' | 'snapshot';
}
export type Action =
  | { type: 'toggle'; id: FileId }
  | {
      type:
        | 'review'
        | 'confirm'
        | 'retry'
        | 'sourceChanged'
        | 'openSnapshot'
        | 'snapshot'
        | 'back'
        | 'record';
    }
  | { type: 'finish'; outcome: 'ok' | 'refused' };
/** Synthetic identity only. No hashing, git, filesystem or approval evidence is produced. */
export const fingerprint = (store: Pick<Store, 'revision' | 'selected'>) =>
  `sample-${store.revision}-${[...store.selected].sort().join('-')}`;
export const proof = (store: Store): Proof => ({
  fingerprint: fingerprint(store),
  files: [...store.selected],
});
export const canConfirm = (store: Store) =>
  ['reviewed', 'retry'].includes(store.state) &&
  store.selected.length > 0 &&
  store.reviewed?.fingerprint === fingerprint(store);
export const canRecord = (store: Store) =>
  store.saved?.fingerprint === fingerprint(store) &&
  store.snapshot === fingerprint(store) &&
  !store.recorded;

export function act(store: Store, action: Action): Store {
  switch (action.type) {
    case 'toggle':
      if (!['preview', 'reviewed', 'changed', 'retry', 'refused'].includes(store.state))
        return store;
      return {
        ...store,
        state: 'preview',
        reviewed: undefined,
        saved: undefined,
        recorded: false,
        selected: store.selected.includes(action.id)
          ? store.selected.filter((id) => id !== action.id)
          : [...store.selected, action.id],
      };
    case 'review':
      return store.selected.length && ['preview', 'changed'].includes(store.state)
        ? { ...store, state: 'reviewed', reviewed: proof(store) }
        : store;
    case 'confirm':
      return canConfirm(store) ? { ...store, state: 'saving' } : store;
    case 'finish':
      if (store.state !== 'saving' || store.reviewed?.fingerprint !== fingerprint(store))
        return store;
      return action.outcome === 'refused'
        ? { ...store, state: 'refused', saved: undefined }
        : {
            ...store,
            state: store.snapshot === fingerprint(store) ? 'saved' : 'stale',
            saved: proof(store),
          };
    case 'retry':
      return store.state === 'refused' ? { ...store, state: 'retry' } : store;
    case 'sourceChanged':
      if (store.state === 'unknown') return store;
      return {
        ...store,
        revision: store.revision + 1,
        state: 'changed',
        reviewed: undefined,
        saved: undefined,
        recorded: false,
        screen: 'save',
      };
    case 'openSnapshot':
      return { ...store, screen: 'snapshot' };
    case 'back':
      return { ...store, screen: 'save' };
    case 'snapshot':
      return store.saved?.fingerprint === fingerprint(store)
        ? { ...store, snapshot: fingerprint(store), state: 'saved', screen: 'save' }
        : store;
    case 'record':
      return canRecord(store) ? { ...store, recorded: true } : store;
  }
}
