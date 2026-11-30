/**
 * Why the connector refused (docs/plans/mailbox-connector.md): a closed set, each with one fixed
 * sentence in `mailboxes.reason.*`. What a server or a resolver said is never kept.
 */
export const MAILBOX_REASONS = [
  'private',
  'unresolved',
  'port',
  'name',
  'timeout',
  'login',
  'tls',
  'limit',
  'size',
  'retrying',
  'uid_validity',
  'unavailable',
] as const;
export type MailboxReason = (typeof MAILBOX_REASONS)[number];

/** A refusal. Its message is its reason; it has no cause and no field that holds a reply. */
export class MailboxRefused extends Error {
  readonly reason: MailboxReason;
  constructor(reason: MailboxReason) {
    super(reason);
    this.name = 'MailboxRefused';
    this.reason = reason;
  }
}

/** The translation key of a reason's sentence (no arguments). */
export const mailboxReasonKey = (reason: MailboxReason) => `mailboxes.reason.${reason}`;

export const refuse = (reason: MailboxReason): never => {
  throw new MailboxRefused(reason);
};

export const isReason = (value: unknown): value is MailboxReason =>
  (MAILBOX_REASONS as readonly unknown[]).includes(value);
