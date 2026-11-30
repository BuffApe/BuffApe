import type { FirebaseWebConfig } from '@buffcore/contracts/push';

/** Whether this app may show notifications: allowed, refused, not asked yet, or not possible here. */
export type Permission = 'granted' | 'denied' | 'prompt' | 'unsupported';

/**
 * What push needs from the platform. Metro takes `platform.web.ts` on the web (Firebase's web SDK)
 * and `platform.native.ts` on phones (React Native Firebase), so neither bundle carries the other.
 */
export interface PushPlatform {
  /** True on phones, where Firebase is configured by the app's native files, not from the API. */
  native: boolean;
  /** The permission now; with `ask`, the system's prompt first when it hasn't been answered. */
  permission: (ask: boolean) => Promise<Permission>;
  /** This app's FCM token. The web needs Firebase's web config (`GET /v1/push/setup`). */
  token: (firebase: FirebaseWebConfig | null) => Promise<string>;
  /** A made-up token kept on this device, for fake push (nothing is ever delivered to it). */
  fakeToken: () => Promise<string>;
  /** Calls `listener` with a tapped notification's link (also the one that opened the app). */
  onOpen: (listener: (link: string) => void) => () => void;
}

/** Where fake push's made-up token is kept on this device. */
export const FAKE_TOKEN_KEY = 'ape.push.fake';

/** A link the app opens itself: a path in the app (`/notes`), never another site. */
export const appPath = (link: unknown): string | null =>
  typeof link === 'string' && link.startsWith('/') && !link.startsWith('//') ? link : null;
