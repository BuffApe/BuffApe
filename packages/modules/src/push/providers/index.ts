import type { FirebaseWebConfig, PushTokenKind } from '@buffcore/contracts/push';
import type { Ctx, ServiceDef, ServiceFields } from '@buffcore/server';
import { apns } from './apns.ts';
import { fcm } from './fcm.ts';
import { webPush } from './web-push.ts';

/**
 * Push providers: one per token kind, each one file here (`fcm.ts`, `apns.ts`, `web-push.ts`),
 * registered as a service (channel `push`) that the Owner turns on in Admin › Services.
 */

/** A token as its provider gets it: a native token, or a `web` subscription as JSON. */
export interface PushTarget {
  kind: PushTokenKind;
  value: string;
}

/** One push, in the recipient's language. */
export interface PushMessage {
  /** Its row in the delivery log. */
  notificationId: string;
  title: string;
  body: string;
  /** Where a tap goes: a path in the app or the console, as the kind gave it. */
  link?: string;
  /**
   * The link as a full URL: on the app (`APE_APP_URL`) for members and devices, on the console
   * (`APE_ADMIN_URL`) for operators. A browser opens this one, FCM's only when it is `https:`.
   */
  url?: string;
  /**
   * The same on every try of the job sending it: no push service takes an idempotency key, so
   * each gives it as its collapse ID or tag, and a push sent again replaces the first.
   */
  idempotencyKey?: string;
}

/** Sent; dead (the token is gone for good: it is deleted); or failed, with a short reason. */
export type PushResult =
  | { status: 'sent' }
  | { status: 'dead' }
  | { status: 'failed'; reason: string };

export interface PushProvider {
  /** The kind of token it sends. One provider per kind. */
  kind: PushTokenKind;
  /** Its service key in Admin › Services, e.g. `fcm`. */
  key: string;
  /** Its service: fields, label and test (`channel: 'push'`). */
  service: ServiceDef;
  /**
   * Send one message to one token with the service's fields. A thrown error counts as failed,
   * its message the reason (redacted); answer `dead` only when the provider says the token is gone.
   */
  send: (
    ctx: Ctx,
    token: PushTarget,
    message: PushMessage,
    config: ServiceFields,
  ) => Promise<PushResult>;
  /** The public key a browser subscribes with (web push's VAPID key), from the fields. */
  publicKey?: (config: ServiceFields) => string | null;
  /** Firebase's public web config, from the fields (FCM's), when they are all set. */
  firebase?: (config: ServiceFields) => FirebaseWebConfig | null;
}

/** BuffCore's providers, in the order Admin › Services lists them. FCM is the default for every platform. */
export const pushProviders: readonly PushProvider[] = [fcm, apns, webPush];
