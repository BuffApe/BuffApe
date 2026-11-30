import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';

// Push (the `push` feature): a member, an operator or a device in profile mode registers its push
// token; each token is of a kind, and that kind's service in Admin › Services sends it.

/**
 * Who sends a token: Firebase Cloud Messaging (the default on iOS, Android and the web, BC-D16),
 * APNs directly (iOS), or web push (browsers, VAPID).
 */
export const PUSH_TOKEN_KINDS = ['fcm', 'apns', 'web'] as const;
export type PushTokenKind = (typeof PUSH_TOKEN_KINDS)[number];

/** A browser's push subscription (`PushSubscription.toJSON()`), the token of a `web` kind. */
export const WebPushSubscription = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000),
  keys: z.object({
    p256dh: z.string().min(1).max(200),
    auth: z.string().min(1).max(100),
  }),
});
export type WebPushSubscription = z.infer<typeof WebPushSubscription>;

/** A native token, as FCM or APNs gave it to the app. */
const nativeToken = z.string().trim().min(1).max(1000);

export const PushTokenInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fcm'), token: nativeToken }),
  z.object({ kind: z.literal('apns'), token: nativeToken }),
  z.object({ kind: z.literal('web'), subscription: WebPushSubscription }),
]);
export type PushTokenInput = z.infer<typeof PushTokenInput>;

/** Firebase's public web config: what a browser needs to get an `fcm` token. Not secret. */
export const FirebaseWebConfig = z.object({
  apiKey: z.string(),
  appId: z.string(),
  messagingSenderId: z.string(),
  projectId: z.string(),
  /** The Web Push certificate's public key, from the Firebase console. */
  vapidKey: z.string(),
});
export type FirebaseWebConfig = z.infer<typeof FirebaseWebConfig>;

/** What the app reads before it asks for permission. */
export const PushSetup = z.object({
  /** The kinds of token this server can send now. */
  kinds: z.array(z.enum(PUSH_TOKEN_KINDS)),
  /** Firebase's web config while FCM is on with its web fields set; null otherwise. */
  firebase: FirebaseWebConfig.nullable(),
  /** Web push's public (VAPID) key, which a browser subscribes with; null while web push is off. */
  webPushKey: z.string().nullable(),
  /** No push service is on outside production: fake push takes every kind and sends nothing. */
  fake: z.boolean(),
});
export type PushSetup = z.infer<typeof PushSetup>;

export const getPushSetup = route({
  method: 'GET',
  path: '/v1/push/setup',
  person: true,
  response: PushSetup,
  actors: ['device', 'profile'],
  name: 'get_setup',
  description:
    "Which kinds of push token this server can send now, Firebase's web config and web push's public key, for the app to read before it asks for permission.",
  closedBecause: "A person's app session",
});

export const registerPushToken = route({
  method: 'POST',
  path: '/v1/push/tokens',
  person: true,
  body: PushTokenInput,
  response: z.object({ id: zId }),
  actors: ['device', 'profile'],
  name: 'register_token',
  description:
    "Register this app's push token for the caller: a member, an operator (the console's browser subscription) or a device in profile mode. A token already registered moves to the caller.",
  closedBecause: "A person's app session",
});

export const removePushToken = route({
  method: 'DELETE',
  path: '/v1/push/tokens/:tokenId',
  person: true,
  params: z.object({ tokenId: zId }),
  response: ok,
  actors: ['device', 'profile'],
  name: 'remove_token',
  description: "Remove one of the caller's push tokens, e.g. on signing out.",
  closedBecause: "A person's app session",
});
