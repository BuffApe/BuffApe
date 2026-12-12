// One piece of work at a time per key, in this process: concurrent callers wait for the one under
// way and share its answer (a sitemap's build, a medium's search). Another API process runs its
// own, so a product with several runs it at most once each.
import type { App } from '@buffcore/server';

const flights = new WeakMap<App, Map<string, Promise<unknown>>>();

/** Run `work` unless the same key's is under way, then share its answer. */
export function singleFlight<T>(app: App, key: string, work: () => Promise<T>): Promise<T> {
  const going = flights.get(app) ?? new Map<string, Promise<unknown>>();
  flights.set(app, going);
  const running = going.get(key);
  if (running) return running as Promise<T>;
  const flight = work().finally(() => going.delete(key));
  going.set(key, flight);
  return flight;
}
