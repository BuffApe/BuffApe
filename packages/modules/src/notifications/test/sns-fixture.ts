import { createSign, generateKeyPairSync, type KeyObject, randomUUID } from 'node:crypto';

/**
 * A made-up Amazon SNS for tests: an RSA key pair made here and a self-signed certificate around
 * it (hand-built DER: no library, and nothing copied from AWS), and messages signed the way SNS
 * signs them. Nothing here is an AWS secret and nothing reaches the network.
 */

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const len = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...len]), body]);
};
const seq = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (bytes: number[]) => der(0x06, Buffer.from(bytes));
const SHA256_RSA = seq(oid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b]), der(0x05));
const name = seq(
  der(0x31, seq(oid([0x55, 0x04, 0x03]), der(0x0c, Buffer.from('sns.amazonaws.com')))),
);
const utc = (date: Date) =>
  der(0x17, Buffer.from(`${date.toISOString().slice(2, 19).replace(/[-:T]/g, '')}Z`));

export interface MadeUpSns {
  key: KeyObject;
  /** The certificate as SNS serves it (PEM). */
  pem: string;
}

export const NOW = new Date('2026-11-19T10:00:00Z');

/** A key pair and certificate valid from one day before NOW to one year after it by default. */
export function madeUpSns(
  from = new Date(NOW.getTime() - 86_400_000),
  to = new Date(NOW.getTime() + 365 * 86_400_000),
): MadeUpSns {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1, 2, 3, 4])),
    SHA256_RSA,
    name,
    seq(utc(from), utc(to)),
    name,
    Buffer.from(publicKey.export({ type: 'spki', format: 'der' })),
  );
  const signature = createSign('RSA-SHA256').update(tbs).sign(privateKey);
  const cert = seq(tbs, SHA256_RSA, der(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const body = cert.toString('base64').replace(/(.{64})/g, '$1\n');
  return {
    key: privateKey,
    pem: `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`,
  };
}

export const TOPIC = 'arn:aws:sns:us-east-1:123456789012:made-up-ses-events';
export const CERT_URL =
  'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-made0up0test.pem';
export const SUBSCRIBE_URL = `https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription&TopicArn=${TOPIC}&Token=made-up-token`;

export interface SnsFields {
  Type: 'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation';
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: '1' | '2';
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
}

/**
 * AWS's canonical string, written out on its own (not the production function): the fields in
 * order, each as the name, a line feed, the value and a line feed; `Subject` only when the
 * message has one.
 */
export function canonicalByHand(m: SnsFields): string {
  const has = m as unknown as Record<string, string | undefined>;
  const names =
    m.Type === 'Notification'
      ? ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type']
      : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return names
    .filter((n) => has[n] !== undefined)
    .map((n) => `${n}\n${has[n]}\n`)
    .join('');
}

/** A message as SNS would send it, signed with `sns.key` over the canonical string. */
export function signedSns(
  sns: MadeUpSns,
  fields: Partial<SnsFields> & { Message: string },
  version: '1' | '2' = '2',
): SnsFields {
  const type = fields.Type ?? 'Notification';
  const message: SnsFields = {
    Type: type,
    MessageId: randomUUID(),
    TopicArn: TOPIC,
    Timestamp: new Date().toISOString(),
    SignatureVersion: version,
    Signature: '',
    SigningCertURL: CERT_URL,
    ...(type === 'Notification' ? {} : { SubscribeURL: SUBSCRIBE_URL, Token: 'made-up-token' }),
    ...fields,
  };
  const text = canonicalByHand(message);
  message.Signature = createSign(version === '2' ? 'RSA-SHA256' : 'RSA-SHA1')
    .update(text, 'utf8')
    .sign(sns.key, 'base64');
  return message;
}

/** SES's event publishing: the JSON SNS carries as `Message`. */
export const sesEvent = (eventType: string, messageId: string, extra: object = {}): string =>
  JSON.stringify({ eventType, mail: { messageId }, ...extra });
