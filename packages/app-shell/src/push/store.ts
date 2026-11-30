import {
  getPushSetup,
  type PushSetup,
  registerPushToken,
  removePushToken,
} from '@buffcore/contracts/push';
import type { Client } from '@buffcore/sdk';
import type { Permission, PushPlatform } from './types.ts';

/**
 * Push in the app, one store per shell: it reads `GET /v1/push/setup` first, asks for permission
 * only through `turnOn`, and registers this app's FCM token for whoever is here (a member, or the
 * device in profile mode), again whenever that changes. The token goes to our API and nowhere else.
 *
 * - `loading`: not settled yet.
 * - `unavailable`: push can't work here (no FCM on the server, no web config, an old browser, or
 *   a failure this run).
 * - `off`: possible, not allowed yet: the product may offer to turn it on.
 * - `blocked`: refused in the system's settings.
 * - `on`: registered.
 */
export type PushState = 'loading' | 'unavailable' | 'off' | 'blocked' | 'on';

const NOT_GRANTED: Record<Exclude<Permission, 'granted'>, PushState> = {
  prompt: 'off',
  denied: 'blocked',
  unsupported: 'unavailable',
};

export function createPushStore(api: Client, platform: PushPlatform) {
  let state: PushState = 'loading';
  let setup: PushSetup | null = null;
  /** Who this app's token is registered for now (`member:<id>`, `device`), and its ID. */
  let registered: { who: string; tokenId: string } | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const set = (next: PushState) => {
    state = next;
    for (const listener of listeners) listener();
    return next;
  };
  /** FCM is on (or push is fake), and the web has Firebase's config. */
  const usable = (s: PushSetup) =>
    s.fake || (s.kinds.includes('fcm') && (platform.native || s.firebase !== null));

  async function settle(who: string, ask: boolean): Promise<PushState> {
    try {
      setup ??= await api.call(getPushSetup, {});
      if (!usable(setup)) return set('unavailable');
      const permission = await platform.permission(ask);
      if (permission !== 'granted') return set(NOT_GRANTED[permission]);
      if (registered?.who === who) return set('on');
      const token = setup.fake ? await platform.fakeToken() : await platform.token(setup.firebase);
      const { id } = await api.call(registerPushToken, { body: { kind: 'fcm', token } });
      registered = { who, tokenId: id };
      return set('on');
    } catch {
      return set('unavailable');
    }
  }

  /** One at a time, in order: a second start or a mode change waits for the first. */
  function run<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task);
    queue = next.catch(() => undefined);
    return next;
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** On start and when who is here changes: register without asking. */
    sync: (who: string) => run(() => settle(who, false)),
    /** The product's "turn on": the system's prompt, then registration. */
    turnOn: (who: string) => run(() => settle(who, true)),
    /** Before a member signs out: their token stops reaching them on this app. */
    forget: () =>
      run(async () => {
        const mine = registered;
        // A device keeps its token: in profile mode signing out only returns to the picker.
        if (!mine?.who.startsWith('member:')) return;
        registered = null;
        await api.call(removePushToken, { params: { tokenId: mine.tokenId } }).catch(() => null);
      }),
  };
}

export type PushStore = ReturnType<typeof createPushStore>;
