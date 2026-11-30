import { type App, settingsOf } from '@buffcore/server';
import { z } from 'zod';

/** What a product sets about mailboxes: `defineApp({ …, settings: { mailboxes: { perAccount } } })`. */
export const mailboxSettingsSchema = z.object({
  /** Mailboxes one account may connect. Default 5. */
  perAccount: z.number().int().min(1).max(1000).default(5),
  /** Mailboxes connected in all. Default 200. */
  total: z.number().int().min(1).max(100_000).default(200),
  /** The largest mail a mailbox may send or receive, in bytes. Default 25 MB. */
  maxMailBytes: z
    .number()
    .int()
    .min(1_000)
    .max(100 * 1024 * 1024)
    .default(25 * 1024 * 1024),
});

export type MailboxConfig = z.input<typeof mailboxSettingsSchema>;
export type MailboxSettings = z.output<typeof mailboxSettingsSchema>;

export const mailboxSettings = (app: Pick<App, 'composition'>): MailboxSettings =>
  settingsOf<MailboxSettings>(app, 'mailboxes');
