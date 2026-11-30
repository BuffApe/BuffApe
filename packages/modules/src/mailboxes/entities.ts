import { defineEntity, EncryptedText, markSensitive, p, primaryId } from '@buffcore/db';

export const MAILBOX_STATES = ['connecting', 'connected', 'needs_attention', 'off'] as const;
export type MailboxState = (typeof MAILBOX_STATES)[number];

/** How a side connects: encrypted always, never plain. */
export const MAILBOX_SECURITY = ['tls', 'starttls'] as const;
export type MailboxSecurity = (typeof MAILBOX_SECURITY)[number];

export interface SmtpSide {
  host: string;
  port: number;
  security: MailboxSecurity;
}
export interface ImapSide extends SmtpSide {
  folder: string;
}

/**
 * One connected mailbox (docs/plans/mailbox-connector.md). `account` owns it; none is the
 * operator's own. At least one of `imap` and `smtp` is set. The secret is encrypted; no function
 * returns it. The marked properties have names nothing else uses, so redaction finds them.
 */
export const MailboxConnection = defineEntity({
  name: 'MailboxConnection',
  tableName: 'mailbox_connection',
  properties: {
    id: primaryId(),
    account: p.uuid().nullable().index(),
    /** The mailbox's own address, lower case; unique. */
    mailAddress: p.text().unique(),
    imap: p.json<ImapSide>().nullable(),
    smtp: p.json<SmtpSide>().nullable(),
    loginName: p.text(),
    /** What the secret is: `password` now; room for an OAuth token. */
    secretKind: p.text(),
    loginSecret: p.type(EncryptedText),
    state: p.enum(MAILBOX_STATES),
    /** A closed reason (`MAILBOX_REASONS`) or null. */
    reason: p.text().nullable(),
    checkedAt: p.datetime().nullable(),
    createdAt: p.datetime().onCreate(() => new Date()),
    /** The reading side's cursor. */
    uidValidity: p.text().nullable(),
    lastUid: p.bigint('number').nullable(),
  },
});

export const MailboxReaderLease = defineEntity({
  name: 'MailboxReaderLease',
  tableName: 'mailbox_reader_lease',
  properties: {
    mailbox: () =>
      p.manyToOne(MailboxConnection).mapToPk().fieldName('mailbox').primary().deleteRule('cascade'),
    holder: p.uuid(),
    expiresAt: p.datetime(),
    opened: p.boolean(),
  },
});
markSensitive('MailboxConnection', {
  mailAddress: 'contact',
  loginName: 'contact',
  loginSecret: 'secret',
});
