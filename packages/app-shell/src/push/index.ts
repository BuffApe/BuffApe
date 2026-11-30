import type { Client } from '@buffcore/sdk';
import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { MeContext, useShell } from '../context.ts';
// No extension: Metro takes platform.web.ts on the web and platform.native.ts on phones.
import { platform } from './platform';
import { createPushStore, type PushState, type PushStore } from './store.ts';

/**
 * `@buffcore/app-shell/push` (the `push` feature): Firebase Cloud Messaging on the web, Android and
 * iOS (BC-D16). Render `<Push onOpen={…} />` once inside `<AppShell>`; read `usePush()` where the
 * product offers to turn push on. See BUSINESS.md, "Push in the app".
 */
export type { PushState } from './store.ts';

const stores = new WeakMap<Client, PushStore>();
function storeFor(api: Client): PushStore {
  const store = stores.get(api) ?? createPushStore(api, platform);
  stores.set(api, store);
  return store;
}

/** Who a token is for here: the signed-in member, or the device in profile mode. */
function useWho(): string | null {
  const { mode, preview } = useShell();
  const me = useContext(MeContext);
  if (preview) return null;
  if (mode === 'profile') return 'device';
  return me ? `member:${me.user.id}` : null;
}

/**
 * Registers this app's token for whoever is here, on start and whenever that changes, without
 * asking for permission; and calls `onOpen` with the path of a tapped notification on a phone
 * (e.g. `router.push`). On the web, Firebase's service worker opens the link itself.
 */
export function Push({ onOpen }: { onOpen?: (link: string) => void }) {
  const { api } = useShell();
  const who = useWho();
  const opened = useRef(onOpen);
  opened.current = onOpen;
  useEffect(() => {
    if (who) void storeFor(api).sync(who);
  }, [api, who]);
  useEffect(() => platform.onOpen((link) => opened.current?.(link)), []);
  return null;
}

export interface PushControls {
  state: PushState;
  /** Ask for permission (the system's prompt), then register. Call it from a person's tap. */
  turnOn: () => Promise<PushState>;
  /**
   * Sign out through this, not `useShell().signOut`: it first removes the member's token, so this
   * phone stops getting their messages. In profile mode the device keeps its token.
   */
  signOut: () => Promise<void>;
}

export function usePush(): PushControls {
  const { api, signOut } = useShell();
  const who = useWho();
  const store = storeFor(api);
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  return {
    state: who ? state : 'unavailable',
    turnOn: () => (who ? store.turnOn(who) : Promise.resolve<PushState>('unavailable')),
    async signOut() {
      await store.forget();
      await signOut();
    },
  };
}
