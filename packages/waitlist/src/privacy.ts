import {
  type AccountDeletion,
  type AccountPeople,
  onDeleteAccount,
  onExportAccount,
} from '@buffcore/modules/privacy';
import type { Ctx } from '@buffcore/server';
import { EntryEntity, toEntry } from './entity.ts';

/**
 * The waitlist's part of privacy. An entry belongs to an email address, not to an account: a
 * person on the list sees theirs on the status page and leaves from it. Once they are a member,
 * their account's export holds the entry under their address, and deleting the account deletes it.
 */
export async function exportWaitlist(ctx: Ctx, { emails = [] }: AccountPeople) {
  const rows = emails.length
    ? await ctx.em.find(EntryEntity, { email: { $in: [...emails] } }, { orderBy: { id: 'asc' } })
    : [];
  const entries = rows.map((row) => ({ ...toEntry(row), referralCode: row.referralCode }));
  return { json: { 'waitlist/entries.json': entries } };
}

export async function deleteWaitlist(ctx: Ctx, { emails = [] }: AccountDeletion) {
  if (emails.length) await ctx.em.nativeDelete(EntryEntity, { email: { $in: [...emails] } });
  return {};
}

export const waitlistPrivacy = [
  onExportAccount.add(exportWaitlist),
  onDeleteAccount.add(deleteWaitlist),
];
