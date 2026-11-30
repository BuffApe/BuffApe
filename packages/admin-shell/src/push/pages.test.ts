// Pages on this device: the store against the push routes' schemas, with a made-up browser.
import { PushSetup, PushTokenInput } from '@buffcore/contracts/push';
import { createClient } from '@buffcore/sdk';
import { describe, expect, it, vi } from 'vitest';
import { fakeFetch } from '../test/helpers.tsx';
import { createPagesStore } from './pages.ts';
import type { PagesPlatform, Permission } from './platform.ts';

const TOKEN_ID = '01928c6e-0000-7000-8000-0000000000a1';
const FIREBASE = {
  apiKey: 'made-up-api-key',
  appId: '1:000:web:made-up',
  messagingSenderId: '000',
  projectId: 'made-up-project',
  vapidKey: 'made-up-vapid-key',
};
const FCM_ON: PushSetup = { kinds: ['fcm'], firebase: FIREBASE, webPushKey: null, fake: false };

function setUp(setup: PushSetup, start: Permission = 'prompt') {
  let now = start;
  const browser: PagesPlatform = {
    permission: vi.fn(async (ask: boolean) => {
      if (ask && now === 'prompt') now = 'granted';
      return now;
    }),
    token: vi.fn(async () => 'web-fcm-token'),
    fakeToken: vi.fn(() => 'fake-made-up'),
  };
  const api = fakeFetch({
    'GET /v1/push/setup': () => ({ body: PushSetup.parse(setup) }),
    'POST /v1/push/tokens': (body) => {
      PushTokenInput.parse(body);
      return { body: { id: TOKEN_ID } };
    },
    [`DELETE /v1/push/tokens/${TOKEN_ID}`]: () => ({ body: { ok: true } }),
  });
  const store = createPagesStore(
    createClient({ baseUrl: 'http://api.test', fetch: api.fetch }),
    browser,
  );
  const sent = () => api.calls.filter((c) => c.key === 'POST /v1/push/tokens').map((c) => c.body);
  return { store, browser, calls: api.calls, sent };
}

describe('pages on this device', () => {
  it('never asks on load: a browser not asked yet is off, and nothing is registered', async () => {
    const { store, browser, sent } = setUp(FCM_ON);
    expect(store.get()).toBe('loading');
    expect(await store.sync()).toBe('off');
    expect(browser.permission).toHaveBeenCalledWith(false);
    expect(browser.permission).not.toHaveBeenCalledWith(true);
    expect(sent()).toEqual([]);
  });

  it("the Owner's tap asks, gets a token with Firebase's web config and registers it", async () => {
    const { store, browser, sent } = setUp(FCM_ON);
    await store.sync();
    expect(await store.turnOn()).toBe('on');
    expect(browser.permission).toHaveBeenLastCalledWith(true);
    expect(browser.token).toHaveBeenCalledWith(FIREBASE);
    expect(sent()).toEqual([{ kind: 'fcm', token: 'web-fcm-token' }]);
    // Asked again (another tap, another load): registered once.
    expect(await store.turnOn()).toBe('on');
    expect(sent()).toHaveLength(1);
  });

  it('registers again on load where permission was given before', async () => {
    const { store, sent } = setUp(FCM_ON, 'granted');
    expect(await store.sync()).toBe('on');
    expect(sent()).toEqual([{ kind: 'fcm', token: 'web-fcm-token' }]);
  });

  it.each([
    ['FCM is off', { ...FCM_ON, kinds: ['web'], webPushKey: 'k' }],
    ['FCM has no web fields', { ...FCM_ON, firebase: null }],
    ['no push service is on in production', { ...FCM_ON, kinds: [] }],
  ])('pages come by email when %s, and the browser is never asked', async (_, setup) => {
    const { store, browser } = setUp(setup as PushSetup);
    expect(await store.turnOn()).toBe('email');
    expect(browser.permission).not.toHaveBeenCalled();
  });

  it('is blocked where the browser refused, and email where it can’t', async () => {
    expect(await setUp(FCM_ON, 'denied').store.turnOn()).toBe('blocked');
    expect(await setUp(FCM_ON, 'unsupported').store.turnOn()).toBe('email');
  });

  it('a failure says email, never a half state', async () => {
    const { store, browser } = setUp(FCM_ON, 'granted');
    vi.mocked(browser.token).mockRejectedValueOnce(new Error('no service worker'));
    expect(await store.sync()).toBe('email');
  });

  it('fake push registers a made-up token kept in this browser, without Firebase', async () => {
    const { store, browser, sent } = setUp({
      kinds: [],
      firebase: null,
      webPushKey: null,
      fake: true,
    });
    expect(await store.turnOn()).toBe('on');
    expect(browser.token).not.toHaveBeenCalled();
    expect(sent()).toEqual([{ kind: 'fcm', token: 'fake-made-up' }]);
  });

  it('forgetting removes the token before signing out, once', async () => {
    const { store, calls } = setUp(FCM_ON, 'granted');
    await store.sync();
    await store.forget();
    await store.forget();
    expect(calls.filter((c) => c.key.startsWith('DELETE'))).toHaveLength(1);
  });

  it('tells its listeners each change', async () => {
    const { store } = setUp(FCM_ON);
    const seen: string[] = [];
    const stop = store.subscribe(() => seen.push(store.get()));
    await store.sync();
    await store.turnOn();
    stop();
    await store.turnOn();
    expect(seen).toEqual(['off', 'on']);
  });
});
