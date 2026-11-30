import type { Client } from '@buffcore/sdk';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useAdmin } from '../admin-context.ts';
import { createPagesStore, type PagesState, type PagesStore } from './pages.ts';
import { browser } from './platform.ts';

export type { PagesState } from './pages.ts';

/** One store per console and operator, so another operator signing in here starts afresh. */
const stores = new WeakMap<Client, Map<string, PagesStore>>();
function storeFor(api: Client, userId: string): PagesStore {
  const mine = stores.get(api) ?? new Map<string, PagesStore>();
  stores.set(api, mine);
  const store = mine.get(userId) ?? createPagesStore(api, browser);
  mine.set(userId, store);
  return store;
}

const EMAIL = { get: (): PagesState => 'email', subscribe: () => () => undefined };

export interface Pages {
  state: PagesState;
  /** Check again without asking, e.g. after notifications were allowed in the browser's settings. */
  sync: () => Promise<PagesState>;
  /** Ask for permission (the browser's prompt), then register. Call it from the Owner's tap. */
  turnOn: () => Promise<PagesState>;
  /** Before signing out: removes this browser's token. */
  forget: () => Promise<void>;
}

/**
 * Pages on this device, for an Owner (pages go to every active Owner, BC-D16); null for anyone
 * else. Without the `push` feature, pages come by email. Checks on load without asking.
 */
export function usePages(): Pages | null {
  const { api, product, me } = useAdmin();
  const owner = me.operator?.roles.includes('owner') ?? false;
  const push = owner && product.features.includes('push');
  const store = push ? storeFor(api, me.user.id) : null;
  const source = store ?? EMAIL;
  const state = useSyncExternalStore(source.subscribe, source.get, source.get);
  useEffect(() => {
    if (store) void store.sync();
  }, [store]);
  // Stable while the store is: the menu checks again each time it opens.
  const controls = useMemo(
    () => ({
      sync: () => store?.sync() ?? Promise.resolve<PagesState>('email'),
      turnOn: () => store?.turnOn() ?? Promise.resolve<PagesState>('email'),
      forget: () => store?.forget() ?? Promise.resolve(),
    }),
    [store],
  );
  return owner ? { state, ...controls } : null;
}
