import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { InboundMail, InboundVerdict } from './inbound-points.ts';

/**
 * What each source gives (docs/plans/inbound-email.md): the proof of a `post`, and the mail, the
 * envelope recipients and the provider's verdicts from a `post`'s headers or a verified SES
 * notification. The verdicts are never read from the message's own headers.
 */

export const INBOUND_MAX_BYTES = 10 * 1024 * 1024;
export const SHARED_SECRET_MIN = 24;

/** A proved mail the seam cannot take: the kind is one of the closed event kinds. */
export class Unacceptable extends Error {
  readonly kind: 'unsupported' | 'shape';
  constructor(kind: 'unsupported' | 'shape') {
    super(kind);
    this.kind = kind;
  }
}

export interface Arrived {
  raw: Buffer;
  envelopeTo: string[];
  verdicts: InboundMail['verdicts'];
}

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest();

/** The shared secret, compared in constant time (both are hashed first, so length does not leak). */
export function proves(given: unknown, secret: string): boolean {
  return typeof given === 'string' && timingSafeEqual(sha(given), sha(secret));
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: that is the point
const ADDRESS = /^[^\s<>\u0000-\u001f\u007f]{1,320}$/u;

/** 1 to 100 recipients, each one address as the provider gave it. */
function recipients(list: readonly unknown[]): string[] {
  const out = list.filter((x): x is string => typeof x === 'string' && ADDRESS.test(x));
  if (out.length === 0 || out.length !== list.length || out.length > 100) {
    throw new Unacceptable('shape');
  }
  return out;
}

const verdictOf = (word: unknown): InboundVerdict | undefined => {
  if (typeof word !== 'string') return undefined;
  const lower = word.toLowerCase();
  return lower === 'pass' || lower === 'fail' ? lower : 'unknown';
};

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? undefined : value);

/** A `post`: the body is the message, the rest is in headers the provider's settings add. */
export function fromPost(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  body: unknown,
): Arrived {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new Unacceptable('shape');
  const to = one(headers['x-inbound-to']);
  if (to === undefined) throw new Unacceptable('shape');
  const spam = verdictOf(one(headers['x-inbound-spam']));
  const virus = verdictOf(one(headers['x-inbound-virus']));
  return {
    raw: body,
    envelopeTo: recipients(to.split(',').map((x) => x.trim())),
    verdicts: { ...(spam ? { spam } : {}), ...(virus ? { virus } : {}) },
  };
}

const Verdict = z.object({ status: z.string().max(40) });
const Received = z.object({
  notificationType: z.literal('Received'),
  content: z.string().optional(),
  receipt: z.object({
    recipients: z.array(z.string().max(400)).max(100),
    spamVerdict: Verdict.optional(),
    virusVerdict: Verdict.optional(),
    action: z.object({ encoding: z.string().max(20).optional() }).optional(),
  }),
});

/**
 * A verified SES notification's inner JSON. Anything that is not a received mail is `ignored`; a
 * received mail with no content (SES stored it in S3, beyond what SNS carries) is `unsupported`.
 */
export function fromSes(text: string): Arrived | 'ignored' {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return 'ignored';
  }
  const kind = (json as { notificationType?: unknown } | null)?.notificationType;
  if (kind !== 'Received') return 'ignored';
  const parsed = Received.safeParse(json);
  if (!parsed.success) throw new Unacceptable('shape');
  const { content, receipt } = parsed.data;
  if (content === undefined) throw new Unacceptable('unsupported');
  const base64 = receipt.action?.encoding?.toUpperCase() === 'BASE64';
  if (base64 && !/^[A-Za-z0-9+/\r\n]*={0,2}$/.test(content)) throw new Unacceptable('shape');
  const raw = Buffer.from(content, base64 ? 'base64' : 'utf8');
  if (raw.length === 0) throw new Unacceptable('shape');
  const spam = verdictOf(receipt.spamVerdict?.status);
  const virus = verdictOf(receipt.virusVerdict?.status);
  return {
    raw,
    envelopeTo: recipients(receipt.recipients),
    verdicts: { ...(spam ? { spam } : {}), ...(virus ? { virus } : {}) },
  };
}
