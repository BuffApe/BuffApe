import { getPushSetup, registerPushToken, removePushToken } from '@buffcore/contracts/push';
import type { Client } from '@buffcore/sdk';
import type { PagesPlatform, Permission } from './platform.ts';

/**
 * Pages on this device, one store per console: it reads `GET /v1/push/setup`, asks for
 * permission only through `turnOn` (the Owner's tap), and registers this browser's FCM token for
 * the signed-in operator. The token goes to our API and nowhere else; nothing is logged.
 *
 * - `loading`: not settled yet.
 * - `email`: pages can't come here (FCM off or without its web fields, an old browser, or a
 *   failure this visit): they come by email.
 * - `off`: possible, not turned on here yet.
 * - `blocked`: notifications refused in the browser's settings.
 * - `on`: this browser's token is registered for the operator.
 */
export type PagesState = 'loading' | 'email' | 'off' | 'blocked' | 'on';

const NOT_GRANTED: Record<Exclude<Permission, 'granted'>, PagesState> = {
  prompt: 'off',
  denied: 'blocked',
  unsupported: 'email',
};

export function createPagesStore(api: Client, platform: PagesPlatform) {
  let state: PagesState = 'loading';
  let tokenId: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const set = (next: PagesState) => {
    state = next;
    for (const listener of listeners) listener();
    return next;
  };

  async function settle(ask: boolean): Promise<PagesState> {
    try {
      const setup = await api.call(getPushSetup, {});
      const firebase = setup.kinds.includes('fcm') ? setup.firebase : null;
      if (!setup.fake && !firebase) return set('email');
      const permission = await platform.permission(ask);
      if (permission !== 'granted') return set(NOT_GRANTED[permission]);
      if (tokenId) return set('on');
      const token = firebase ? await platform.token(firebase) : platform.fakeToken();
      ({ id: tokenId } = await api.call(registerPushToken, { body: { kind: 'fcm', token } }));
      return set('on');
    } catch {
      return set('email');
    }
  }

  /** One at a time, in order: a tap waits for the check on load. */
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
    /** On load: registers again where permission was given before, without asking. */
    sync: () => run(() => settle(false)),
    /** The Owner's tap: the browser's prompt, then registration. */
    turnOn: () => run(() => settle(true)),
    /** Before signing out: pages stop coming to this browser. */
    forget: () =>
      run(async () => {
        const mine = tokenId;
        tokenId = null;
        if (mine) await api.call(removePushToken, { params: { tokenId: mine } }).catch(() => null);
      }),
  };
}

export type PagesStore = ReturnType<typeof createPagesStore>;
