/** Synthetic level-only save. No production policy, signatures, files or routes. */
export const levels = ['auto', 'guide', 'review', 'lead'] as const;
export type Level = (typeof levels)[number];
export type Store = {
  committed: Level;
  proposed: Level;
  status: 'idle' | 'pending' | 'saved' | 'refused';
  operation: number;
};
export type Action =
  | { type: 'choose'; level: Level }
  | { type: 'finish'; operation: number; ok: boolean }
  | { type: 'retry' };

/** Working-copy downgrades apply now; upgrades need the committed choice. */
export function effective(store: Store): Level {
  return levels.indexOf(store.committed) > levels.indexOf(store.proposed)
    ? store.committed
    : store.proposed;
}
export const agentChoosesDesign = (store: Store) => effective(store) === 'auto';

export function act(store: Store, action: Action): Store {
  if (action.type === 'choose') {
    if (store.status === 'pending' || action.level === store.proposed) return store;
    return { ...store, proposed: action.level, status: 'pending', operation: store.operation + 1 };
  }
  if (action.type === 'retry') {
    return store.status === 'refused'
      ? { ...store, status: 'pending', operation: store.operation + 1 }
      : store;
  }
  if (store.status !== 'pending' || action.operation !== store.operation) return store;
  return action.ok
    ? { ...store, committed: store.proposed, status: 'saved' }
    : { ...store, status: 'refused' };
}
