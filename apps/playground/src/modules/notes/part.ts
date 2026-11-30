// A note is a part of its account (W9): a right can be given on one note, e.g. to delete it, and
// "Who can do what" offers the account's notes by title.
import { zId } from '@buffcore/contracts';
import { parts } from '@buffcore/modules/identity';
import { findUpload, moveUpload } from '@buffcore/modules/uploads';
import { AppError, type Ctx } from '@buffcore/server';
import { NoteEntity } from './entity.ts';

const notMovable = (reason: 'profileNote' | 'profileImage' | 'sharedImage') =>
  new AppError({
    code: 'part_not_movable',
    status: 409,
    messageKey: `notes.errors.${reason}`,
  });

async function noteForMove(ctx: Ctx, id: string) {
  const note = await ctx.em.findOneOrFail(NoteEntity, { id }, { refresh: true });
  if (note.profileId) throw notMovable('profileNote');
  if (note.imageId) {
    const image = await findUpload(ctx.em, note.imageId, { lock: true });
    if (!image || image.profileId || image.accountId !== note.accountId)
      throw notMovable('profileImage');
    if (await ctx.em.count(NoteEntity, { imageId: note.imageId, id: { $ne: note.id } }))
      throw notMovable('sharedImage');
  }
  return note;
}

export const notePart = parts.add({
  note: {
    description: 'A note in the account',
    accountOf: async (ctx, id) =>
      zId.safeParse(id).success
        ? ((await ctx.em.findOne(NoteEntity, { id }, { refresh: true }))?.accountId ?? null)
        : null,
    list: async (ctx, accountId) =>
      (await ctx.em.find(NoteEntity, { accountId }, { orderBy: { id: 'desc' } })).map(
        ({ id, title }) => ({ id, title }),
      ),
    checkMove: async (ctx, id) => {
      await noteForMove(ctx, id);
    },
    moveTo: async (ctx, { id, toAccountId }) => {
      const note = await noteForMove(ctx, id);
      if (note.imageId && !(await moveUpload(ctx.em, note.imageId, note.accountId, toAccountId)))
        throw notMovable('profileImage');
      note.accountId = toAccountId;
    },
  },
});
