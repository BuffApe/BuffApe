import type { FirebaseWebConfig } from '@buffcore/contracts/push';

/**
 * The browser's side of pages on this device: notification permission and an FCM token from
 * Firebase's web SDK, configured from `GET /v1/push/setup` (BC-D16). The console's Vite plugin
 * serves the service worker; it is registered in Firebase's own scope with Firebase's public
 * config in its URL. Firebase is loaded only when a token is needed, never with the console.
 */
export const SERVICE_WORKER = '/firebase-messaging-sw.js';
export const SERVICE_WORKER_SCOPE = '/firebase-cloud-messaging-push-scope';
/** Where fake push's made-up token is kept in this browser (development, no push service on). */
export const FAKE_TOKEN_KEY = 'ape.admin.push.fake';
const APP_NAME = 'ape-pages';

/** Allowed, refused, not asked yet, or not possible in this browser. */
export type Permission = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface PagesPlatform {
  /** The permission now; with `ask`, the browser's prompt first when it hasn't been answered. */
  permission: (ask: boolean) => Promise<Permission>;
  token: (firebase: FirebaseWebConfig) => Promise<string>;
  fakeToken: () => string;
}

async function permission(ask: boolean): Promise<Permission> {
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  const { isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) return 'unsupported';
  const now =
    ask && Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
  if (now === 'default') return 'prompt';
  return now === 'granted' ? 'granted' : 'denied';
}

async function token(firebase: FirebaseWebConfig): Promise<string> {
  const [{ getApps, initializeApp }, { getMessaging, getToken }] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ]);
  const { vapidKey, ...config } = firebase;
  const app = getApps().find((a) => a.name === APP_NAME) ?? initializeApp(config, APP_NAME);
  const registration = await navigator.serviceWorker.register(
    `${SERVICE_WORKER}?${new URLSearchParams(config)}`,
    { scope: SERVICE_WORKER_SCOPE },
  );
  return getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
}

function fakeToken(): string {
  try {
    const kept = localStorage.getItem(FAKE_TOKEN_KEY);
    if (kept) return kept;
    const made = `fake-${crypto.randomUUID()}`;
    localStorage.setItem(FAKE_TOKEN_KEY, made);
    return made;
  } catch {
    return `fake-${crypto.randomUUID()}`;
  }
}

export const browser: PagesPlatform = { permission, token, fakeToken };
