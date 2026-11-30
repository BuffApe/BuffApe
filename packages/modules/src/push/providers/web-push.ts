import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes } from 'node:crypto';
import type { Ctx, ServiceDef, ServiceFields } from '@buffcore/server';
import type { PushMessage, PushProvider, PushResult, PushTarget } from './index.ts';
import { signJwt } from './jwt.ts';
import { testPushService } from './owner-test.ts';

/**
 * Web push (browsers): the message is encrypted for the browser's subscription (RFC 8291,
 * aes128gcm) and the request signed with the service's VAPID key pair (RFC 8292), both with
 * `node:crypto`. The key pair is made the first time the Owner turns the service on or tests it;
 * the Owner sets only the contact (`subject`). The browser's service worker gets the message as
 * JSON: `{ id, title, body, link? }`.
 */

/** A subscription as a `web` token's value holds it. */
interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const b64url = (data: Buffer | string) => Buffer.from(data).toString('base64url');
const fromB64url = (text: string) => Buffer.from(text, 'base64url');

/** How long the push service keeps a message for a browser that's offline: one day. */
const TTL_SECONDS = 86_400;
/** How long a VAPID signature is good for (RFC 8292 allows at most 24 hours). */
const JWT_SECONDS = 12 * 3600;

/** A new VAPID key pair: the public key as an uncompressed P-256 point, the private as its 32 bytes. */
export function vapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(ecdh.getPrivateKey()) };
}

/** Throws unless the fields hold a matching key pair and a mailto: or https: contact. */
export function checkFields(fields: ServiceFields): void {
  if (!/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(fields.subject ?? ''))
    throw new Error('The contact must be a mailto: or https: address');
  let matches = false;
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(fromB64url(fields.privateKey ?? ''));
    matches = b64url(ecdh.getPublicKey()) === fields.publicKey;
  } catch {
    // not a P-256 private key
  }
  if (!matches) throw new Error("The VAPID keys don't make a pair");
}

/** The `Authorization` header: an ES256 JWT for the push service's origin, and the public key. */
export function vapidHeader(endpoint: string, fields: ServiceFields, now = Date.now()): string {
  const publicKey = fromB64url(fields.publicKey ?? '');
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: fields.privateKey ?? '',
      x: b64url(publicKey.subarray(1, 33)),
      y: b64url(publicKey.subarray(33, 65)),
    },
  });
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + JWT_SECONDS,
    sub: fields.subject ?? '',
  };
  const jwt = signJwt('ES256', {}, claims, key);
  return `vapid t=${jwt}, k=${fields.publicKey}`;
}

/** The payload encrypted for one subscription, as one aes128gcm record with its header. */
export function encrypt(payload: Buffer, keys: Subscription['keys']): Buffer {
  const browserKey = fromB64url(keys.p256dh);
  const ecdh = createECDH('prime256v1');
  const serverKey = ecdh.generateKeys();
  const shared = ecdh.computeSecret(browserKey);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), browserKey, serverKey]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, fromB64url(keys.auth), keyInfo, 32));
  const salt = randomBytes(16);
  const derive = (info: string, length: number) =>
    Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from(`Content-Encoding: ${info}\0`), length));
  const cipher = createCipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
  // One record, so it is the last: the padding delimiter 0x02, and no padding.
  const sealed = Buffer.concat([cipher.update(payload), cipher.update(Buffer.from([2]))]);
  const ciphertext = Buffer.concat([sealed, cipher.final(), cipher.getAuthTag()]);
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  const keyId = Buffer.from([serverKey.length]);
  return Buffer.concat([salt, recordSize, keyId, serverKey, ciphertext]);
}

/**
 * The `Topic` header (RFC 8030) from the job's key: web push takes no idempotency key, but a
 * message sent again with the same topic replaces the first while the browser hasn't fetched it.
 * At most 32 characters of the URL-safe alphabet, so a UUID loses its dashes.
 */
const topicOf = (key: string | undefined) => key?.replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

function subscriptionOf(token: PushTarget): Subscription {
  const parsed = JSON.parse(token.value) as Partial<Subscription>;
  if (typeof parsed.endpoint !== 'string' || !parsed.keys?.p256dh || !parsed.keys.auth)
    throw new Error('Not a web push subscription');
  return parsed as Subscription;
}

async function send(
  ctx: Ctx,
  token: PushTarget,
  message: PushMessage,
  fields: ServiceFields,
): Promise<PushResult> {
  const { endpoint, keys } = subscriptionOf(token);
  const { notificationId: id, title, body, link } = message;
  const payload = Buffer.from(JSON.stringify({ id, title, body, ...(link ? { link } : {}) }));
  const topic = topicOf(message.idempotencyKey);
  const res = await ctx.app.http.request({
    method: 'POST',
    url: endpoint,
    headers: {
      authorization: vapidHeader(endpoint, fields),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(TTL_SECONDS),
      ...(topic ? { topic } : {}),
    },
    body: encrypt(payload, keys),
  });
  // 404 and 410: the browser unsubscribed or the subscription expired.
  if (res.status === 404 || res.status === 410) return { status: 'dead' };
  if (res.status >= 300)
    return { status: 'failed', reason: `The push service refused it (status ${res.status})` };
  return { status: 'sent' };
}

/** The keys and contact; then a test message to the Owner's own browsers, when they have any. */
async function test(ctx: Ctx, fields: ServiceFields) {
  checkFields(fields);
  return testPushService(ctx, { kind: 'web', send }, fields, async () => {});
}

const service: ServiceDef = {
  channel: 'push',
  label: 'admin.services.names.web',
  fields: {
    subject: { label: 'admin.services.fields.web.subject' },
    publicKey: { label: 'admin.services.fields.web.publicKey', generated: true },
    privateKey: { label: 'admin.services.fields.web.privateKey', secret: true, generated: true },
  },
  test,
  generate: async () => vapidKeys(),
};

export const webPush: PushProvider = {
  kind: 'web',
  key: 'web',
  service,
  send,
  publicKey: (fields) => fields.publicKey || null,
};
