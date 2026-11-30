import { AsyncLocalStorage } from 'node:async_hooks';

/** A self-disconnect must outlive the transaction it stops. */
export const handingOffMailbox = new AsyncLocalStorage<string>();

/** Same-process disconnect and erasure stop readers before deleting rows. */
const readers = new Map<string, Set<() => void>>();

export function trackReader(id: string, stop: () => void): () => void {
  const active = readers.get(id) ?? new Set();
  active.add(stop);
  readers.set(id, active);
  return () => {
    active.delete(stop);
    if (!active.size) readers.delete(id);
  };
}

export function stopLocalReader(id: string): void {
  for (const stop of readers.get(id) ?? []) stop();
}
