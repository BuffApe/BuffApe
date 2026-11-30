import type { FirebaseWebConfig } from '@buffcore/contracts/push';
import type { App, ServiceDef, ServiceFields } from '@buffcore/server';
import type { PushMessage, PushProvider } from './index.ts';
import { fingerprint, signJwt } from './jwt.ts';
import { testPushService } from './owner-test.ts';

/**
 * Firebase Cloud Messaging, HTTP v1 (`fcm` tokens from Android, iOS and browsers; the default
 * for all three): a service account's key signs a JWT, Google's token endpoint exchanges it for
 * an access token (kept until five minutes before it expires), and each message is one POST. FCM's "unregistered" answer means the token is gone.
 */
export const FCM_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const fcmSendUrl = (projectId: string) =>
  `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

interface Account {
  client_email: string;
  private_key: string;
}

function accountOf(json: string | undefined): Account {
  let account: Partial<Account>;
  try {
    account = JSON.parse(json ?? '') as Partial<Account>;
  } catch {
    throw new Error("The service account key isn't valid JSON");
  }
  if (typeof account?.client_email !== 'string' || typeof account.private_key !== 'string')
    throw new Error('The service account key has no client_email or private_key');
  return account as Account;
}

/** Access tokens by a fingerprint of the account, never by the key itself. */
const accessTokens = new Map<string, { token: string; until: number }>();

/** Forget every access token (tests, and an FCM answer that the token is no longer valid). */
export const forgetFcmTokens = () => accessTokens.clear();

/** What Google or FCM said, in a few words: its code and message, never the request. */
function said(text: string): string {
  try {
    const body = JSON.parse(text) as {
      error?: string | { status?: string; message?: string };
      error_description?: string;
    };
    const parts =
      typeof body.error === 'object'
        ? [body.error.status, body.error.message]
        : [body.error, body.error_description];
    return parts.filter((s) => typeof s === 'string' && s).join(': ');
  } catch {
    return '';
  }
}

const refused = (who: string, status: number, text: string) =>
  new Error(`${who} (status ${status}${said(text) ? `, ${said(text)}` : ''})`.slice(0, 300));

/** An access token for the service account: the cached one, or a new one from Google. */
export async function fcmAccessToken(app: Pick<App, 'http'>, fields: ServiceFields) {
  const account = accountOf(fields.serviceAccount);
  const key = fingerprint(account.client_email, account.private_key);
  const cached = accessTokens.get(key);
  if (cached && cached.until > Date.now()) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: account.client_email,
    scope: FCM_SCOPE,
    aud: FCM_TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };
  const assertion = signJwt('RS256', {}, claims, account.private_key);
  const res = await app.http.request({
    method: 'POST',
    url: FCM_TOKEN_URL,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
    retries: 2,
  });
  if (res.status >= 300) throw refused('Google refused the service account', res.status, res.text);
  const { access_token, expires_in } = res.json<{ access_token?: unknown; expires_in?: unknown }>();
  if (typeof access_token !== 'string' || !access_token)
    throw new Error('Google answered without an access token');
  const seconds = typeof expires_in === 'number' ? expires_in : 3600;
  accessTokens.set(key, { token: access_token, until: Date.now() + (seconds - 300) * 1000 });
  return access_token;
}

/** FCM's error code from an error's details, e.g. `UNREGISTERED`. */
function errorCode(text: string): string | null {
  try {
    const body = JSON.parse(text) as { error?: { details?: { errorCode?: unknown }[] } };
    const code = body.error?.details?.find((d) => typeof d.errorCode === 'string')?.errorCode;
    return typeof code === 'string' ? code : null;
  } catch {
    return null;
  }
}

/**
 * One HTTP v1 message that works for a token from Android, iOS or a browser: the notification,
 * `data` (strings), Android's high priority, APNs' alert priority and sound, and web push's
 * notification, which opens the full URL only when it is `https:` (FCM accepts no other; its
 * service worker opens only the app's own origin). The native app opens `data.link` itself.
 * FCM takes no idempotency key: the job's key is each platform's tag (Android, the web) or
 * collapse ID (APNs), so a message sent again replaces the first on the device. Never Android's
 * `collapse_key`, which keeps only four per device while it is offline.
 */
export function fcmMessage(token: string, message: PushMessage) {
  const { title, body, link, idempotencyKey: tag } = message;
  const url = message.url ?? link;
  return {
    token,
    notification: { title, body },
    data: { notificationId: message.notificationId, ...(link ? { link } : {}) },
    android: { priority: 'high', ...(tag ? { notification: { tag } } : {}) },
    apns: {
      headers: { 'apns-priority': '10', ...(tag ? { 'apns-collapse-id': tag } : {}) },
      payload: { aps: { sound: 'default' } },
    },
    webpush: {
      notification: { title, body, ...(tag ? { tag } : {}) },
      ...(url?.startsWith('https://') ? { fcm_options: { link: url } } : {}),
    },
  };
}

/** Send one message to one `fcm` token. */
const send: PushProvider['send'] = async (ctx, token, message, config) => {
  const accessToken = await fcmAccessToken(ctx.app, config);
  const res = await ctx.app.http.request({
    method: 'POST',
    url: fcmSendUrl(config.projectId ?? ''),
    headers: { authorization: `Bearer ${accessToken}` },
    body: { message: fcmMessage(token.value, message) },
  });
  if (res.status < 300) return { status: 'sent' };
  // Only FCM's own code: a 404 alone may be a wrong project ID, which must not drop tokens.
  if (errorCode(res.text) === 'UNREGISTERED') return { status: 'dead' };
  if (res.status === 401) forgetFcmTokens();
  return {
    status: 'failed',
    reason: refused('FCM refused the message', res.status, res.text).message,
  };
};

/** Firebase's public web config, when every web field is set (a product may use FCM on phones only). */
function firebase(fields: ServiceFields): FirebaseWebConfig | null {
  const { webApiKey, webAppId, messagingSenderId, projectId, vapidKey } = fields;
  if (!webApiKey || !webAppId || !messagingSenderId || !projectId || !vapidKey) return null;
  return { apiKey: webApiKey, appId: webAppId, messagingSenderId, projectId, vapidKey };
}

const label = (field: string) => `admin.services.fields.fcm.${field}`;
const webField = (field: string) => ({ label: label(field), optional: true as const });

const service: ServiceDef = {
  channel: 'push',
  label: 'admin.services.names.fcm',
  fields: {
    projectId: { label: label('projectId') },
    serviceAccount: { label: label('serviceAccount'), secret: true },
    webApiKey: webField('webApiKey'),
    webAppId: webField('webAppId'),
    messagingSenderId: webField('messagingSenderId'),
    vapidKey: webField('vapidKey'),
  },
  test: (ctx, fields) =>
    testPushService(ctx, { kind: 'fcm', send }, fields, async () => {
      await fcmAccessToken(ctx.app, fields);
    }),
};

/** FCM: BuffCore's default push service for iOS, Android and the web. */
export const fcm: PushProvider = { kind: 'fcm', key: 'fcm', service, send, firebase };
