import {
  getPushSetup,
  type PushSetup,
  registerPushToken,
  removePushToken,
} from '@buffcore/contracts/push';
import { createClient } from '@buffcore/sdk';
import { describe, expect, it, vi } from 'vitest';
import { routeApi } from '../../test/route-api.tsx';
import { platform as elsewhere } from './platform.ts';
import { createPushStore } from './store.ts';
import type { Permission, PushPlatform } from './types.ts';

const TOKEN_ID = '01928c6e-0000-7000-8000-0000000f0001';
const FIREBASE = {
  apiKey: 'made-up-api-key',
  appId: '1:000:web:made-up',
  messagingSenderId: '000',
  projectId: 'made-up-project',
  vapidKey: 'made-up-vapid-key',
};
const FCM_ON: PushSetup = { kinds: ['fcm'], firebase: FIREBASE, webPushKey: null, fake: false };

function fakePlatform(permission: Permission, native = false) {
  const asked: boolean[] = [];
  const platform = {
    native,
    permission: vi.fn(async (ask: boolean) => {
      asked.push(ask);
      return ask && permission === 'prompt' ? 'granted' : permission;
    }),
    token: vi.fn(async () => 'fcm-token-1'),
    fakeToken: vi.fn(async () => 'fake-token-1'),
    onOpen: () => () => undefined,
  } satisfies PushPlatform;
  return { platform, asked };
}

/** A store against the fake API: the setup it answers, and every registration it takes. */
function start(setup: PushSetup, permission: Permission, native = false) {
  const api = routeApi([
    [getPushSetup, () => ({ body: setup })],
    [registerPushToken, () => ({ body: { id: TOKEN_ID } })],
    [removePushToken, () => ({ body: { ok: true } })],
  ]);
  const client = createClient({ baseUrl: 'http://api.test', fetch: api.fetch });
  const { platform, asked } = fakePlatform(permission, native);
  return { store: createPushStore(client, platform), api, platform, asked };
}

describe('push in the app', () => {
  it('reads the setup first and never asks for permission on its own', async () => {
    const { store, api, asked } = start(FCM_ON, 'prompt');
    expect(store.get()).toBe('loading');
    expect(await store.sync('member:1')).toBe('off');
    expect(asked).toEqual([false]);
    expect(api.calls.map((c) => c.route)).toEqual([getPushSetup]);
  });

  it("asks when the product turns it on, then registers this app's FCM token", async () => {
    const { store, api, asked, platform } = start(FCM_ON, 'prompt');
    await store.sync('member:1');
    expect(await store.turnOn('member:1')).toBe('on');
    expect(asked).toEqual([false, true]);
    expect(platform.token).toHaveBeenCalledWith(FIREBASE);
    expect(api.called(registerPushToken).map((c) => c.body)).toEqual([
      { kind: 'fcm', token: 'fcm-token-1' },
    ]);
    // The setup is read once.
    expect(api.called(getPushSetup)).toHaveLength(1);
  });

  it('registers on start without asking when permission was given before', async () => {
    const { store, api, asked } = start(FCM_ON, 'granted');
    expect(await store.sync('member:1')).toBe('on');
    expect(asked).toEqual([false]);
    expect(api.called(registerPushToken)).toHaveLength(1);
  });

  it('registers again only when who is here changes (a member, then the device)', async () => {
    const { store, api } = start(FCM_ON, 'granted');
    await Promise.all([store.sync('member:1'), store.sync('member:1')]);
    expect(api.called(registerPushToken)).toHaveLength(1);
    await store.sync('device');
    await store.sync('member:2');
    expect(api.called(registerPushToken)).toHaveLength(3);
  });

  it("is unavailable without FCM on the server, or on the web without Firebase's web config", async () => {
    const apnsOnly = start({ ...FCM_ON, kinds: ['apns', 'web'] }, 'granted');
    expect(await apnsOnly.store.sync('member:1')).toBe('unavailable');
    expect(apnsOnly.asked).toEqual([]);

    const noWebConfig = { ...FCM_ON, firebase: null };
    const web = start(noWebConfig, 'granted');
    expect(await web.store.sync('member:1')).toBe('unavailable');
    // A phone is configured by its own files.
    const phone = start(noWebConfig, 'granted', true);
    expect(await phone.store.sync('member:1')).toBe('on');
    expect(phone.platform.token).toHaveBeenCalledWith(null);
  });

  it('registers a made-up token while push is fake, without asking Firebase', async () => {
    const fake: PushSetup = {
      kinds: ['fcm', 'apns', 'web'],
      firebase: null,
      webPushKey: null,
      fake: true,
    };
    const { store, api, platform } = start(fake, 'granted');
    expect(await store.sync('member:1')).toBe('on');
    expect(platform.token).not.toHaveBeenCalled();
    expect(api.called(registerPushToken)[0]?.body).toEqual({ kind: 'fcm', token: 'fake-token-1' });
  });

  it('says blocked when refused, and unavailable when not possible or failing', async () => {
    expect(await start(FCM_ON, 'denied').store.turnOn('member:1')).toBe('blocked');
    expect(await start(FCM_ON, 'unsupported').store.turnOn('member:1')).toBe('unavailable');
    const failing = start(FCM_ON, 'granted');
    failing.platform.token.mockRejectedValueOnce(new Error('no network'));
    expect(await failing.store.sync('member:1')).toBe('unavailable');
    expect(failing.api.called(registerPushToken)).toEqual([]);
  });

  it("removes a member's token before sign-out, and keeps a device's", async () => {
    const member = start(FCM_ON, 'granted');
    await member.store.sync('member:1');
    await member.store.forget();
    expect(member.api.called(removePushToken).map((c) => c.params)).toEqual([
      { tokenId: TOKEN_ID },
    ]);
    // Signed in again: registered again.
    await member.store.sync('member:1');
    expect(member.api.called(registerPushToken)).toHaveLength(2);

    const device = start(FCM_ON, 'granted');
    await device.store.sync('device');
    await device.store.forget();
    expect(device.api.called(removePushToken)).toEqual([]);
  });

  it('tells its listeners when the state changes', async () => {
    const { store } = start(FCM_ON, 'granted');
    const seen: string[] = [];
    const stop = store.subscribe(() => seen.push(store.get()));
    await store.sync('member:1');
    stop();
    await store.sync('device');
    expect(seen).toEqual(['on']);
  });
});

describe('push where neither platform file applies (Node, tests)', () => {
  it('is unavailable', async () => {
    const client = createClient({
      baseUrl: 'http://api.test',
      fetch: start(FCM_ON, 'granted').api.fetch,
    });
    expect(await createPushStore(client, elsewhere).sync('member:1')).toBe('unavailable');
    await expect(elsewhere.token(null)).rejects.toThrow();
    await expect(elsewhere.fakeToken()).rejects.toThrow();
    expect(elsewhere.onOpen(() => undefined)()).toBeUndefined();
  });
});
