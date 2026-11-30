import { onDeleteAccount, onExportAccount } from '@buffcore/modules/privacy';
import { onDeleteProfile } from '@buffcore/modules/profiles';
import type { Ctx } from '@buffcore/server';
import { NoteEntity, toNote } from './entity.ts';

/**
 * Notes' part of privacy: an account's export holds its notes; deleting a profile deletes the
 * notes it wrote (profiles' `onDeleteProfile`), and deleting an account all of its notes, inside
 * the deletion's transaction. The images are uploads, which the uploads feature exports and
 * deletes itself.
 */
export async function exportNotes(ctx: Ctx, { accountId }: { accountId: string }) {
  const rows = await ctx.em.find(NoteEntity, { accountId }, { orderBy: { id: 'asc' } });
  return {
    json: { 'notes/notes.json': rows.map((n) => ({ ...toNote(n), profileId: n.profileId })) },
  };
}

export async function deleteProfileNotes(ctx: Ctx, { profileId }: { profileId: string }) {
  await ctx.em.nativeDelete(NoteEntity, { profileId });
  return {};
}

export async function deleteAccountNotes(ctx: Ctx, { accountId }: { accountId: string }) {
  await ctx.em.nativeDelete(NoteEntity, { accountId });
  return {};
}

export const notesPrivacy = [
  onExportAccount.add(exportNotes),
  onDeleteProfile.add(deleteProfileNotes),
  onDeleteAccount.add(deleteAccountNotes),
];
