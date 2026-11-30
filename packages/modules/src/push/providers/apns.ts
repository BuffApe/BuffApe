import { type ClientHttp2Session, connect } from 'node:http2';
import type { ServiceDef, ServiceFields } from '@buffcore/server';
import type { PushProvider } from './index.ts';
import { fingerprint, signJwt } from './jwt.ts';
import { testPushService } from './owner-test.ts';

/**
 * Apple Push Notification service (`apns` tokens), directly over HTTP/2: a `.p8` key signs an
 * ES256 JWT (key ID, team ID; kept 50 minutes, as Apple asks for at most one an hour and no more
 * than one every 20 minutes), the topic is the app's bundle ID, and the environment is
 * production unless the Owner sets `sandbox` (development builds). One connection per
 * environment stays open between messages, as Apple asks, and closes after a minute idle.
 * 410 and Unregistered mean the token is gone.
 */
export const APNS_ORIGINS = {
  production: 'https://api.push.apple.com',
  sandbox: 'https://api.sandbox.push.apple.com',
} as const;

type Origins = Record<keyof typeof APNS_ORIGINS, string>;

/** A token no phone has: Apple answers BadDeviceToken to a request it otherwise accepts. */
export const APNS_TEST_TOKEN = '0'.repeat(64);

const JWT_LIFE_MS = 50 * 60_000;
const jwts = new Map<string, { token: string; until: number }>();
const sessions = new Map<string, ClientHttp2Session>();

/** Close the open connections and forget the signed tokens (tests, and a refused token). */
export function closeApns(): void {
  for (const session of sessions.values()) session.close();
  sessions.clear();
  jwts.clear();
}

function providerToken(fields: ServiceFields): string {
  const { keyId = '', teamId = '', privateKey = '' } = fields;
  const key = fingerprint(keyId, teamId, privateKey);
  const cached = jwts.get(key);
  if (cached && cached.until > Date.now()) return cached.token;
  const iat = Math.floor(Date.now() / 1000);
  const token = signJwt('ES256', { kid: keyId }, { iss: teamId, iat }, privateKey);
  jwts.set(key, { token, until: Date.now() + JWT_LIFE_MS });
  return token;
}

function originOf(origins: Origins, environment: string | undefined): string {
  const env = environment?.trim() || 'production';
  if (env !== 'production' && env !== 'sandbox')
    throw new Error('The environment is production or sandbox');
  return origins[env];
}

function sessionFor(origin: string): ClientHttp2Session {
  const open = sessions.get(origin);
  if (open && !open.closed && !open.destroyed) return open;
  const session = connect(origin);
  session.unref();
  session.setTimeout(60_000, () => session.close());
  // A failed connection fails its requests, which say why.
  session.on('error', () => {});
  session.on('close', () => {
    if (sessions.get(origin) === session) sessions.delete(origin);
  });
  sessions.set(origin, session);
  return session;
}

interface Answer {
  status: number;
  reason: string | null;
}

/** One POST over the environment's connection; Apple's reason from the body when it gives one. */
function post(origin: string, path: string, headers: Record<string, string>, body: string) {
  return new Promise<Answer>((resolve, reject) => {
    const req = sessionFor(origin).request({ ':method': 'POST', ':path': path, ...headers });
    let status = 0;
    let text = '';
    req.setTimeout(10_000, () => req.destroy(new Error('APNs did not answer in time')));
    req.on('response', (h) => {
      status = Number(h[':status']);
    });
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      text += chunk;
    });
    req.on('end', () => resolve({ status, reason: reasonOf(text) }));
    req.on('error', (error) => reject(new Error(`APNs could not be reached: ${error.message}`)));
    req.end(body);
  });
}

function reasonOf(text: string): string | null {
  try {
    const { reason } = JSON.parse(text) as { reason?: unknown };
    return typeof reason === 'string' ? reason : null;
  } catch {
    return null;
  }
}

const refusal = ({ status, reason }: Answer) =>
  `APNs refused the message (status ${status}${reason ? `, ${reason}` : ''})`;

/**
 * Ask Apple to deliver `payload` to `token`; a refused provider token is signed anew next time.
 * APNs takes no idempotency key: `collapseId` (the job's key) makes a message sent again replace
 * the first on the phone.
 */
async function request(
  origins: Origins,
  fields: ServiceFields,
  token: string,
  payload: object,
  collapseId?: string,
) {
  const answer = await post(
    originOf(origins, fields.environment),
    `/3/device/${encodeURIComponent(token)}`,
    {
      authorization: `bearer ${providerToken(fields)}`,
      'apns-topic': fields.bundleId ?? '',
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'content-type': 'application/json',
      ...(collapseId ? { 'apns-collapse-id': collapseId } : {}),
    },
    JSON.stringify(payload),
  );
  if (answer.status === 403) jwts.clear();
  return answer;
}

/**
 * Gone for good: 410 or Unregistered. BadDeviceToken is only failed: a token sent to the wrong
 * environment gets it too, and a wrong setting must not delete every iPhone's token.
 */
const isDead = ({ status, reason }: Answer) => status === 410 || reason === 'Unregistered';

/** APNs as a provider; tests pass the origin of a fake HTTP/2 server. */
export function apnsProvider(origins: Origins = APNS_ORIGINS): PushProvider {
  const send: PushProvider['send'] = async (_ctx, token, message, config) => {
    const payload = {
      aps: { alert: { title: message.title, body: message.body } },
      notificationId: message.notificationId,
      ...(message.link ? { link: message.link } : {}),
    };
    const answer = await request(origins, config, token.value, payload, message.idempotencyKey);
    if (answer.status === 200) return { status: 'sent' };
    if (isDead(answer)) return { status: 'dead' };
    return { status: 'failed', reason: refusal(answer) };
  };

  /** The credentials alone: a request to a token no phone has, which Apple accepts as BadDeviceToken. */
  const checkCredentials = async (fields: ServiceFields) => {
    const answer = await request(origins, fields, APNS_TEST_TOKEN, { aps: {} });
    if (answer.reason !== 'BadDeviceToken') throw new Error(refusal(answer));
  };

  const service: ServiceDef = {
    channel: 'push',
    label: 'admin.services.names.apns',
    fields: {
      keyId: { label: 'admin.services.fields.apns.keyId' },
      teamId: { label: 'admin.services.fields.apns.teamId' },
      bundleId: { label: 'admin.services.fields.apns.bundleId' },
      privateKey: { label: 'admin.services.fields.apns.privateKey', secret: true },
      environment: { label: 'admin.services.fields.apns.environment', optional: true },
    },
    test: (ctx, fields) =>
      testPushService(ctx, { kind: 'apns', send }, fields, () => checkCredentials(fields)),
  };

  return { kind: 'apns', key: 'apns', service, send };
}

export const apns = apnsProvider();
