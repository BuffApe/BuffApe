// The browser's side of pages: permission and an FCM token, with Firebase mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, FAKE_TOKEN_KEY, SERVICE_WORKER_SCOPE } from './platform.ts';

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
  answer = 'granted';
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
  vi.stubGlobal('Notification', { permission: 'default', requestPermission });
});
afterEach(() => vi.unstubAllGlobals());

describe("the console's browser", () => {
  it("doesn't prompt unless asked, and prompts when asked", async () => {
    expect(await browser.permission(false)).toBe('prompt');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(await browser.permission(true)).toBe('granted');
    answer = 'denied';
    expect(await browser.permission(true)).toBe('denied');
  });

  it('reads an answered permission without prompting again', async () => {
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission });
    expect(await browser.permission(true)).toBe('granted');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("is unsupported where Firebase Messaging can't work", async () => {
    firebase.supported = false;
    expect(await browser.permission(true)).toBe('unsupported');
    vi.stubGlobal('Notification', undefined);
    expect(await browser.permission(false)).toBe('unsupported');
  });

  it("gets a token with the setup's config, its service worker given that config in its URL", async () => {
    expect(await browser.token(CONFIG)).toBe('web-fcm-token');
    const { vapidKey, ...config } = CONFIG;
    expect(firebase.initializeApp).toHaveBeenCalledWith(config, 'ape-pages');
    const [url, options] = register.mock.calls[0] as unknown as [string, object];
    const sw = new URL(url, 'https://console.example.test');
    expect(sw.pathname).toBe('/firebase-messaging-sw.js');
    expect(Object.fromEntries(sw.searchParams)).toEqual(config);
    expect(options).toEqual({ scope: '/firebase-cloud-messaging-push-scope' });
    expect(firebase.getToken).toHaveBeenCalledWith(
      { app: { name: 'ape-pages' } },
      { vapidKey, serviceWorkerRegistration: registration },
    );
    firebase.apps.push({ name: 'ape-pages' });
    await browser.token(CONFIG);
    expect(firebase.initializeApp).toHaveBeenCalledTimes(1);
  });

  it('keeps one made-up token in this browser for fake push', () => {
    const first = browser.fakeToken();
    expect(first).toMatch(/^fake-/);
    expect(browser.fakeToken()).toBe(first);
    expect(localStorage.getItem(FAKE_TOKEN_KEY)).toBe(first);
  });
});
