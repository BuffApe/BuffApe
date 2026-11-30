import type { FirebaseWebConfig } from '@buffcore/contracts/push';
import { getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { safeStorage } from '../safe-storage.ts';
import { FAKE_TOKEN_KEY, type Permission, type PushPlatform } from './types.ts';

/**
 * Push on the web: Firebase's web SDK, configured from `GET /v1/push/setup`. The product's app
 * serves BuffCore's service worker (`@buffcore/app-shell/web/firebase-messaging-sw.js`) at its root;
 * the app registers it with Firebase's public config in its URL, so nothing in it is hard-coded.
 * The service worker shows a notification while the app is in the background and, on a tap,
 * opens its link (FCM opens only the app's own https URLs), so `onOpen` has nothing to do here.
 */
export const SERVICE_WORKER = '/firebase-messaging-sw.js';
/** Firebase's own scope, so the worker never takes over a product's own service worker. */
export const SERVICE_WORKER_SCOPE = '/firebase-cloud-messaging-push-scope';
const APP_NAME = 'ape-push';

async function supported(): Promise<boolean> {
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) return false;
  return isSupported();
}

async function permission(ask: boolean): Promise<Permission> {
  if (!(await supported())) return 'unsupported';
  const now =
    ask && Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
  if (now === 'default') return 'prompt';
  return now === 'granted' ? 'granted' : 'denied';
}

async function token(firebase: FirebaseWebConfig | null): Promise<string> {
  if (!firebase) throw new Error('FCM has no web config');
  const { vapidKey, ...config } = firebase;
  const app = getApps().find((a) => a.name === APP_NAME) ?? initializeApp(config, APP_NAME);
  const registration = await navigator.serviceWorker.register(
    `${SERVICE_WORKER}?${new URLSearchParams(config)}`,
    { scope: SERVICE_WORKER_SCOPE },
  );
  return getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
}

async function fakeToken(): Promise<string> {
  const store = safeStorage();
  const kept = store.get(FAKE_TOKEN_KEY);
  if (kept) return kept;
  const made = `fake-${crypto.randomUUID()}`;
  store.set(FAKE_TOKEN_KEY, made);
  return made;
}

export const platform: PushPlatform = {
  native: false,
  permission,
  token,
  fakeToken,
  onOpen: () => () => undefined,
};
