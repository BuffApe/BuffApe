import { inspect } from 'node:util';
import { type Ctx, hookPoint } from '@buffcore/server';

/**
 * The inbound mail seam's hook (docs/plans/inbound-email.md): an extension answers it with
 * `onInboundMail.add(fn)` in its `contributes`, and parses, threads and routes the mail itself.
 */

/** The original message bytes. Printing, logging or serializing it shows `[redacted]`: call `bytes()` to read. */
export class SensitiveBytes {
  readonly #bytes: Buffer;
  constructor(bytes: Buffer) {
    this.#bytes = bytes;
  }
  /** The message exactly as the provider gave it. */
  bytes(): Buffer {
    return this.#bytes;
  }
  get size(): number {
    return this.#bytes.length;
  }
  toJSON(): string {
    return '[redacted]';
  }
  toString(): string {
    return '[redacted]';
  }
  [inspect.custom](): string {
    return '[redacted]';
  }
}

export type InboundVerdict = 'pass' | 'fail' | 'unknown';

/** A proved mail, as the hook receives it. */
export interface InboundMail {
  /** The source it came through. */
  service: 'ses' | 'post' | 'mailbox';
  /** The envelope recipients as the provider gave them (not the `To` header). */
  envelopeTo: readonly string[];
  /** Its Message-ID, or `<sha256-of-its-bytes@inbound.invalid>` when it has none that can be trusted. */
  messageId: string;
  inReplyTo?: string;
  references?: readonly string[];
  /** The provider's verdicts, never a header of the message. A verdict the provider did not give is absent. */
  verdicts: { spam?: InboundVerdict; virus?: InboundVerdict };
  receivedAt: Date;
  raw: SensitiveBytes;
}

type Inbound = (ctx: Ctx, mail: InboundMail) => Promise<void>;

/**
 * A mail arrived and was proved, once per mail: `ctx.em` is the transaction that also records the
 * mail as handled, so the answer's own writes and that record commit together. The answer has
 * 30 seconds. A failed attempt rolls back and can be retried up to the five-attempt limit.
 * A mailbox reader that loses ownership rolls back without counting an attempt.
 * Key any outside effect by `messageId` and the recipient it is for. The sender chooses the
 * Message-ID, so two different mails may share one.
 */
export const onInboundMail = hookPoint<Inbound>('notifications.onInboundMail', 'all');

/** Only verified deliveries dispatch with their registered handlers' grants. */
export const callInboundMail = hookPoint<Inbound>(onInboundMail.name, 'all', {
  extensionContext: true,
}).call;
