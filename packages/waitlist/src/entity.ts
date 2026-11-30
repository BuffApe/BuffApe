import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';
import type { WaitlistEntry } from './contract.ts';

/**
 * One person on the waitlist, by email address. Not a member of any account: they join from the
 * public launch page. They confirm the address by opening the link emailed to them; only then do
 * they hold a place, can be invited, and count for whoever referred them.
 */
export const EntryEntity = defineEntity({
  name: 'WaitlistEntry',
  tableName: 'waitlist_entries',
  properties: {
    id: primaryId(),
    /** Lowercased and trimmed: one entry per address. */
    email: p.text().unique(),
    /** Their own code, in the referral link they share. */
    referralCode: p.text().unique(),
    /** The entry whose link they joined through, if any. */
    referredBy: p.uuid().nullable().index(),
    /** Where they came from (`?src=`): a short checked word, never free text. */
    source: p.text().nullable(),
    /** The language they joined in, for their emails. */
    locale: p.text(),
    /** People who joined through their link and confirmed: it moves them up. */
    referrals: p.integer().default(0),
    joinedAt: p.datetime().onCreate(() => new Date()),
    confirmedAt: p.datetime().nullable(),
    invitedAt: p.datetime().nullable(),
  },
});
// An email address is contact data: redacted from logs, and declared in the extension's `reads`.
markSensitive('WaitlistEntry', { email: 'contact' });

export const toEntry = (row: {
  id: string;
  email: string;
  source?: string | null;
  referrals: number;
  joinedAt: Date;
  confirmedAt?: Date | null;
  invitedAt?: Date | null;
}): WaitlistEntry => ({
  id: row.id,
  email: row.email,
  source: row.source ?? null,
  referrals: row.referrals,
  joinedAt: row.joinedAt.toISOString(),
  confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
  invitedAt: row.invitedAt ? row.invitedAt.toISOString() : null,
});
