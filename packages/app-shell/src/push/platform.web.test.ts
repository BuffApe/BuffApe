import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platform, SERVICE_WORKER_SCOPE } from './platform.web.ts';
import { FAKE_TOKEN_KEY } from './types.ts';

const firebase = vi.hoisted(() => ({
  supported: true,
  apps: [] as { name: string }[],
  initializeApp: vi.fn((_config: object, name: string) => ({ name })),
  getMessaging: vi.fn((app: { name: string }) => ({ app })),
  getToken: vi.fn(async () => 'web-fcm-token'),
}));
vi.mock('firebase/app', () => ({
  getApps: () => firebase.apps,
  initializeApp: firebase.initializeApp,
}));
vi.mock('firebase/messaging', () => ({
  isSupported: async () => firebase.supported,
  getMessaging: firebase.getMessaging,
  getToken: firebase.getToken,
}));

const CONFIG = {
  apiKey: 'made-up-api-key',
  appId: '1:000:web:made-up',
  messagingSenderId: '000',
  projectId: 'made-up-project',
  vapidKey: 'made-up-vapid-key',
};

const registration = { scope: SERVICE_WORKER_SCOPE };
const register = vi.fn(async () => registration);
let answer: NotificationPermission = 'granted';
const requestPermission = vi.fn(async () => answer);

beforeEach(() => {
  firebase.supported = true;
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
  vi.stubGlobal('Notification', { permission: 'default', requestPermission });
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('push on the web', () => {
  it("doesn't prompt unless asked, and prompts once when asked", async () => {
    expect(await platform.permission(false)).toBe('prompt');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(await platform.permission(true)).toBe('granted');
    answer = 'denied';
    expect(await platform.permission(true)).toBe('denied');
    expect(requestPermission).toHaveBeenCalledTimes(2);
    answer = 'granted';
  });

  it('reads an answered permission without prompting again', async () => {
    vi.stubGlobal('Notification', { permission: 'denied', requestPermission });
    expect(await platform.permission(true)).toBe('denied');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("is unsupported where Firebase Messaging can't work", async () => {
    firebase.supported = false;
    expect(await platform.permission(true)).toBe('unsupported');
    vi.stubGlobal('Notification', undefined);
    firebase.supported = true;
    expect(await platform.permission(false)).toBe('unsupported');
  });

  it("gets a token with the setup's config, its service worker given that config in its URL", async () => {
    expect(await platform.token(CONFIG)).toBe('web-fcm-token');
    const { vapidKey, ...config } = CONFIG;
    expect(firebase.initializeApp).toHaveBeenCalledWith(config, 'ape-push');
    const [url, options] = register.mock.calls[0] as unknown as [string, object];
    const sw = new URL(url, 'https://app.example.test');
    expect(sw.pathname).toBe('/firebase-messaging-sw.js');
    expect(Object.fromEntries(sw.searchParams)).toEqual(config);
    expect(options).toEqual({ scope: '/firebase-cloud-messaging-push-scope' });
    expect(firebase.getToken).toHaveBeenCalledWith(
      { app: { name: 'ape-push' } },
      { vapidKey, serviceWorkerRegistration: registration },
    );
  });

  it('starts Firebase once, and needs the web config', async () => {
    firebase.apps = [{ name: 'ape-push' }];
    await platform.token(CONFIG);
    expect(firebase.initializeApp).not.toHaveBeenCalled();
    await expect(platform.token(null)).rejects.toThrow('FCM has no web config');
    firebase.apps = [];
  });

  it("keeps fake push's made-up token in the browser, and opens nothing itself", async () => {
    const first = await platform.fakeToken();
    expect(first).toMatch(/^fake-/);
    expect(await platform.fakeToken()).toBe(first);
    expect(localStorage.getItem(FAKE_TOKEN_KEY)).toBe(first);
    const listener = vi.fn();
    platform.onOpen(listener)();
    expect(listener).not.toHaveBeenCalled();
  });

  it('makes a fake token even when the browser keeps nothing', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
      throw new Error('blocked');
    });
    expect(await platform.fakeToken()).toMatch(/^fake-/);
  });
});
