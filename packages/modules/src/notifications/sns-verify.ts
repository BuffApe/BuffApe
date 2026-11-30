import { createVerify } from 'node:crypto';
import type { App } from '@buffcore/server';
import { certificate, SnsRefusal, SnsUnavailable, validAt } from './sns-certificate.ts';
import type { SnsMessage } from './sns-message.ts';

export { SnsRefusal, SnsUnavailable };

/**
 * Checking an Amazon SNS message (docs/plans/ses-email.md, slice 2): the topic, the age, the
 * signature over the canonical string and the certificate it names. Nothing in the message is
 * trusted for what it says, only checked for its shape; inbound mail reuses this file.
 */

/** `arn:aws:sns:<region>:<12 digits>:<name>`: the partition and region say where SNS's host is. */
export const TOPIC_ARN =
  /^arn:(aws|aws-cn|aws-us-gov):sns:([a-z]{2}(?:-[a-z]+)+-\d):\d{12}:[A-Za-z0-9_-]{1,256}(?:\.fifo)?$/;

/** The one SNS host a configured topic's certificate and subscribe address may name. */
export function snsHost(topicArn: string): string | undefined {
  const match = TOPIC_ARN.exec(topicArn);
  if (!match) return undefined;
  return `sns.${match[2]}.amazonaws.com${match[1] === 'aws-cn' ? '.cn' : ''}`;
}

const CERT_PATH = /^\/SimpleNotificationService-[A-Za-z0-9-]{1,100}\.pem$/;
/** Nothing that could change how a URL is read: a backslash, a space, a control or non-ASCII character. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
const ODD = /[\\\s\u0000-\u001f\u007f-￿]/;

/** The certificate's address: exactly `https://<the topic's SNS host>/SimpleNotificationService-….pem`. */
export function certificateUrl(raw: string, topicArn: string): string | undefined {
  const host = snsHost(topicArn);
  if (!host || raw.length > 400 || ODD.test(raw)) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  // spelled exactly as the parser writes it: no port, user, query, fragment or odd case
  if (raw !== `https://${host}${url.pathname}` || !CERT_PATH.test(url.pathname)) return undefined;
  return raw;
}

/** A subscription's address: that host, `/`, `Action=ConfirmSubscription` and our topic, once each. */
export function subscribeUrl(raw: string, topicArn: string): URL | undefined {
  const host = snsHost(topicArn);
  if (!host || raw.length > 2048 || ODD.test(raw) || !raw.startsWith(`https://${host}/`)) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const once = (name: string) => {
    const all = url.searchParams.getAll(name);
    return all.length === 1 ? all[0] : undefined;
  };
  const fits =
    url.hostname === host &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    once('Action') === 'ConfirmSubscription' &&
    once('TopicArn') === topicArn &&
    Boolean(once('Token'));
  return fits ? url : undefined;
}

const NOTIFICATION = ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'] as const;
const CONFIRMATION = [
  'Message',
  'MessageId',
  'SubscribeURL',
  'Timestamp',
  'Token',
  'TopicArn',
  'Type',
] as const;

/**
 * The string SNS signs: each of the type's fields, in AWS's (alphabetical) order, as its name on
 * one line and its value on the next, each line ended by a line feed. `Subject` is left out when
 * the message has none; any other field missing means no string.
 */
export function canonicalString(message: SnsMessage): string | undefined {
  const names = message.Type === 'Notification' ? NOTIFICATION : CONFIRMATION;
  let out = '';
  for (const name of names) {
    const value = message[name as keyof SnsMessage];
    if (value === undefined) {
      if (name === 'Subject') continue;
      return undefined;
    }
    out += `${name}\n${value}\n`;
  }
  return out;
}

const MAX_AGE_MS = 60 * 60_000;
const MAX_AHEAD_MS = 5 * 60_000;

/**
 * Throws unless this message is signed by Amazon SNS for `topicArn` and is not old: the topic
 * must be the configured one, the time within the last hour, the certificate address a
 * `SimpleNotificationService` file on the topic's own SNS host, and the signature (version 1,
 * SHA1, or 2, SHA256) valid over the canonical string for that certificate's key.
 */
export async function verifySns(
  app: Pick<App, 'http'>,
  message: SnsMessage,
  topicArn: string,
  now: number = Date.now(),
): Promise<void> {
  if (message.TopicArn !== topicArn || !TOPIC_ARN.test(topicArn)) throw new SnsRefusal('topic');
  const sent = Date.parse(message.Timestamp);
  if (!Number.isFinite(sent) || now - sent > MAX_AGE_MS || sent - now > MAX_AHEAD_MS) {
    throw new SnsRefusal('old');
  }
  const canonical = canonicalString(message);
  const url = certificateUrl(message.SigningCertURL, topicArn);
  if (canonical === undefined || url === undefined) throw new SnsRefusal('shape');
  if (message.Type !== 'Notification' && !subscribeUrl(message.SubscribeURL ?? '', topicArn)) {
    throw new SnsRefusal('shape');
  }
  const cert = await certificate(app, url);
  if (!validAt(cert, now)) {
    throw new SnsRefusal('certificate');
  }
  let ok = false;
  try {
    ok = createVerify(message.SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1')
      .update(canonical, 'utf8')
      .verify(cert.publicKey, message.Signature, 'base64');
  } catch {
    // a key that cannot verify (not RSA) is a failed check
  }
  if (!ok) throw new SnsRefusal('signature');
}

/** Follows a verified confirmation's address (only that shape of it), once; a failure asks for a resend. */
export async function confirmSubscription(
  app: Pick<App, 'http'>,
  message: SnsMessage,
  topicArn: string,
): Promise<void> {
  const url = message.SubscribeURL ?? '';
  if (!subscribeUrl(url, topicArn)) throw new SnsRefusal('shape');
  try {
    const res = await app.http.request({
      method: 'GET',
      url,
      redirect: 'error',
      maxBytes: 64 * 1024,
      timeoutMs: 10_000,
      retries: 0,
    });
    if (res.status < 200 || res.status >= 300) throw new Error('status');
  } catch {
    throw new SnsUnavailable();
  }
}
