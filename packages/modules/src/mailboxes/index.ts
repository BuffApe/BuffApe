import type { Ctx } from '@buffcore/server';
import { connect, disconnect } from './connect.ts';
import type { ConnectInput } from './input.ts';
import { counts, list } from './list.ts';
import { type MailboxMail, send } from './send.ts';
import { productionDeps } from './transport.ts';
import type { MailboxView } from './view.ts';

export type { MailboxConfig, MailboxSettings } from './config.ts';
export type { ImapSide, MailboxSecurity, MailboxState, SmtpSide } from './entities.ts';
export type { ConnectInput, SideInput } from './input.ts';
export { default, mailboxesModule } from './manifest.ts';
export {
  MAILBOX_REASONS,
  type MailboxReason,
  MailboxRefused,
  mailboxReasonKey,
} from './refusal.ts';
export type { MailboxMail } from './send.ts';
export type { MailboxView } from './view.ts';

/** Connect a mailbox: guards each host, proves each login and the IMAP folder. A failure stores nothing. */
export const connectMailbox = (ctx: Ctx, input: ConnectInput): Promise<MailboxView> =>
  connect(productionDeps, ctx, input);

/** Delete a mailbox and its secret. Idempotent. */
export const disconnectMailbox = (ctx: Ctx, id: string): Promise<{ disconnected: boolean }> =>
  disconnect(ctx, id);

/** An account's mailboxes (`account: null` is the operator's own), never the secret or the login name. */
export const listMailboxes = (
  ctx: Ctx,
  query: { account: string | null },
): Promise<MailboxView[]> => list(ctx, query);

/** Send one mail as the mailbox; returns its Message-ID. */
export const sendFromMailbox = (ctx: Ctx, id: string, mail: MailboxMail): Promise<string> =>
  send(productionDeps, ctx, id, mail);

/** What a product meters: IMAP-side mailboxes that are connected, and all of them. */
export const mailboxCounts = (
  ctx: Ctx,
  query?: { account?: string | null },
): Promise<{ connected: number; total: number }> => counts(ctx, query);
