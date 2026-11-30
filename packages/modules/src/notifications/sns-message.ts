import { ACCOUNT_ID } from '@buffcore/server';
import { z } from 'zod';

/**
 * What Amazon SNS posts, and what SES puts inside it (docs/plans/ses-email.md, slice 2). Only the
 * shapes: nothing here is trusted until `sns-verify.ts` has checked the signature.
 */

/** SNS's own maximum for a message (256 KB). */
export const SNS_BODY_MAX = 256 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** The SNS envelope: the fields that are signed, and the signature with its certificate's address. */
export const SnsMessage = z.object({
  Type: z.enum(['Notification', 'SubscriptionConfirmation', 'UnsubscribeConfirmation']),
  MessageId: z.string().regex(UUID),
  TopicArn: z.string().max(400),
  Message: z.string().max(SNS_BODY_MAX),
  Timestamp: z.string().regex(ISO_TIME),
  SignatureVersion: z.enum(['1', '2']),
  Signature: z.string().max(1400).regex(BASE64),
  SigningCertURL: z.string().max(400),
  Subject: z.string().max(2048).optional(),
  SubscribeURL: z.string().max(2048).optional(),
  Token: z.string().max(2048).optional(),
});
export type SnsMessage = z.infer<typeof SnsMessage>;

/** The envelope in a request's body (text), or why it is not one: not JSON, or a shape that does not fit. */
export function readSnsMessage(body: unknown): SnsMessage | 'json' | 'shape' {
  let raw: unknown;
  try {
    raw = JSON.parse(typeof body === 'string' ? body : '');
  } catch {
    return 'json';
  }
  const parsed = SnsMessage.safeParse(raw);
  return parsed.success ? parsed.data : 'shape';
}

/** One SES event, reduced to what the delivery rows and the product's events need. */
export type SesEvent =
  | { kind: 'delivered' | 'complained'; messageId: string; account?: string }
  | {
      kind: 'bounced';
      messageId: string;
      bounce: 'permanent' | 'transient' | 'undetermined';
      account?: string;
    }
  /** A kind we do not act on (Send, Open, Click, DeliveryDelay, a paused tenant, one SES adds later). */
  | { kind: 'other' }
  /** A kind we act on whose shape does not fit what we read. */
  | { kind: 'unreadable' };

const messageId = z.string().regex(/^[\w.=@-]{1,200}$/);
// SES lists a message tag's values as an array under its name; only our own `bc-account` tag is read,
// and only as an account ID. Tags that do not fit are dropped, never a reason to refuse the event.
const mail = z.object({
  messageId,
  tags: z.record(z.string(), z.array(z.string())).optional().catch(undefined),
});
const accountOf = (m: { tags?: Record<string, string[]> | undefined }) => {
  const account = m.tags?.['bc-account']?.[0];
  return account !== undefined && ACCOUNT_ID.test(account) ? { account } : {};
};
const withMail = z.object({ mail });
const bounceShape = z.object({
  mail,
  bounce: z.object({ bounceType: z.enum(['Permanent', 'Transient', 'Undetermined']) }),
});

/**
 * The inner JSON of a verified notification. SES's event publishing names the kind `eventType`;
 * its older identity notifications name it `notificationType`; both are read.
 */
export function readSesEvent(text: string): SesEvent {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'unreadable' };
  }
  if (typeof raw !== 'object' || raw === null) return { kind: 'unreadable' };
  const record = raw as Record<string, unknown>;
  const name = record.eventType ?? record.notificationType;
  if (name === 'Delivery' || name === 'Complaint') {
    const parsed = withMail.safeParse(raw);
    if (!parsed.success) return { kind: 'unreadable' };
    const { mail: m } = parsed.data;
    return {
      kind: name === 'Delivery' ? 'delivered' : 'complained',
      messageId: m.messageId,
      ...accountOf(m),
    };
  }
  if (name === 'Bounce') {
    const parsed = bounceShape.safeParse(raw);
    if (!parsed.success) return { kind: 'unreadable' };
    const bounce = parsed.data.bounce.bounceType.toLowerCase() as 'permanent';
    const { mail: m } = parsed.data;
    return { kind: 'bounced', messageId: m.messageId, bounce, ...accountOf(m) };
  }
  return { kind: 'other' };
}
