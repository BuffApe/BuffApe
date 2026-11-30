// The operator menu's pages line: never asks on load, asks on the Owner's tap, says email otherwise.
import { PushSetup, PushTokenInput } from '@buffcore/contracts/push';
import { createClient } from '@buffcore/sdk';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AdminContext,
  type AdminContextValue,
  type Prefs,
  PrefsContext,
} from '../admin-context.ts';
import { fakeFetch, owner, plainEnglish, product, renderIn } from '../test/helpers.tsx';
import { OperatorMenu } from './OperatorMenu.tsx';

vi.mock('firebase/app', () => ({ getApps: () => [], initializeApp: () => ({}) }));
vi.mock('firebase/messaging', () => ({
  isSupported: async () => true,
  getMessaging: () => ({}),
  getToken: async () => 'web-fcm-token',
}));

const TOKEN_ID = '01928c6e-0000-7000-8000-0000000000a2';
const FCM_ON: PushSetup = {
  kinds: ['fcm'],
  firebase: {
    apiKey: 'made-up-api-key',
    appId: '1:000:web:made-up',
    messagingSenderId: '000',
    projectId: 'made-up-project',
    vapidKey: 'made-up-vapid-key',
  },
  webPushKey: null,
  fake: false,
};
const requestPermission = vi.fn(async () => 'granted' as NotificationPermission);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { register: async () => ({}) },
    configurable: true,
  });
  vi.stubGlobal('Notification', { permission: 'default', requestPermission });
});
afterEach(() => vi.unstubAllGlobals());

function show({ setup = FCM_ON, me = owner, features = ['push'], locale = 'en' } = {}) {
  const api = fakeFetch({
    'GET /v1/push/setup': () => ({ body: PushSetup.parse(setup) }),
    'POST /v1/push/tokens': (body) => ({ body: { id: TOKEN_ID, ...PushTokenInput.parse(body) } }),
    [`DELETE /v1/push/tokens/${TOKEN_ID}`]: () => ({ body: { ok: true } }),
  });
  const signOut = vi.fn(async () => undefined);
  const admin = {
    // A new client per test: the pages store is kept per client.
    api: createClient({ baseUrl: 'http://api.test', fetch: api.fetch }),
    product: { ...product, features },
    me,
    signOut,
  } as unknown as AdminContextValue;
  const prefs = { mode: 'system', setMode: () => undefined } as unknown as Prefs;
  const view = renderIn(
    <AdminContext.Provider value={admin}>
      <PrefsContext.Provider value={prefs}>
        <OperatorMenu />
      </PrefsContext.Provider>
    </AdminContext.Provider>,
    locale,
  );
  fireEvent.click(screen.getByRole('button', { name: /Olivia Owner/ }));
  return { ...api, signOut, view };
}

const tokens = (calls: { key: string; body: unknown }[]) =>
  calls.filter((c) => c.key === 'POST /v1/push/tokens');
/** Pages' calls alone: the menu reads the Owner's alerts too (`alerts.test.tsx`). */
const pushCalls = (calls: { key: string; body: unknown }[]) =>
  calls.filter((c) => c.key.includes('/v1/push/'));

describe('pages on this device in the operator menu', () => {
  it("never asks for permission on load; the Owner's tap asks, then registers", async () => {
    const { calls } = show();
    const turnOn = await screen.findByRole('button', { name: 'Get pages on this device' });
    expect(new Set(pushCalls(calls).map((c) => c.key))).toEqual(new Set(['GET /v1/push/setup']));
    expect(requestPermission).not.toHaveBeenCalled();
    fireEvent.click(turnOn);
    await screen.findByText('Safety pages come to this device and by email.');
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(tokens(calls).map((c) => c.body)).toEqual([{ kind: 'fcm', token: 'web-fcm-token' }]);
  });

  it('with FCM off, says pages come by email and offers nothing', async () => {
    show({ setup: { ...FCM_ON, kinds: [], firebase: null } });
    await screen.findByText('Safety pages come to you by email.');
    expect(screen.queryByRole('button', { name: 'Get pages on this device' })).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('without the push feature, says email without asking the API', async () => {
    const { calls } = show({ features: [] });
    expect(screen.getByText('Safety pages come to you by email.')).toBeTruthy();
    expect(pushCalls(calls)).toEqual([]);
  });

  it('says how to unblock notifications the browser refused', async () => {
    vi.stubGlobal('Notification', { permission: 'denied', requestPermission });
    show();
    await screen.findByText(/Notifications are blocked for this site/);
  });

  it('checks again each time the menu opens: allowed in the settings since, it offers pages', async () => {
    vi.stubGlobal('Notification', { permission: 'denied', requestPermission });
    show();
    await screen.findByText(/Notifications are blocked for this site/);
    vi.stubGlobal('Notification', { permission: 'default', requestPermission });
    const toggle = screen.getByRole('button', { name: /Olivia Owner/ });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    await screen.findByRole('button', { name: 'Get pages on this device' });
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('shows nothing about pages to an operator who isn’t an Owner', async () => {
    const { calls } = show({
      me: { ...owner, operator: { roles: ['support'], needsTwoFactor: false } },
    });
    expect(screen.queryByText(/Safety pages/)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('signing out removes this browser’s token first', async () => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission });
    const { calls, signOut } = show();
    await screen.findByText('Safety pages come to this device and by email.');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalled());
    expect(calls.map((c) => c.key)).toContain(`DELETE /v1/push/tokens/${TOKEN_ID}`);
  });

  it('every line goes through t()', async () => {
    const { view } = show({ locale: 'en-XA' });
    await screen.findByRole('button', { name: /Ĝ/ });
    const menu = view.container.querySelector('section') as Element;
    expect(plainEnglish(menu, ['Olivia Owner', 'owner@example.test'])).toEqual([]);
  });
});
