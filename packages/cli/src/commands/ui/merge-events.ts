type Listener = (event: 'save' | 'level' | 'hold', path: string) => void;
const listeners = new Set<Listener>();

export function onMergeEvent(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Save and control actions can run outside the chat engine in the same studio. */
export function mergeEvent(event: Parameters<Listener>[0], path: string) {
  for (const listener of listeners) listener(event, path);
}

/** The studio facts a save or a turn changes under the cache: the level, the unsaved files. */
export type ChangedFact = 'levels' | 'unsaved';
type FactListener = (facts: ChangedFact[]) => void;
const factListeners = new Set<FactListener>();

export function onFactsChanged(listener: FactListener) {
  factListeners.add(listener);
  return () => factListeners.delete(listener);
}

/** Tells the studio's facts cache that these were just changed here, so it never serves the old. */
export function factsChanged(...facts: ChangedFact[]) {
  // A listener that throws must never fail the save that announced the change.
  for (const listener of factListeners) {
    try {
      listener(facts);
    } catch {
      // The next refresh reads the facts again.
    }
  }
}
