import { handle, notFound, pageOf } from '@buffcore/server';
import { getNoteForOperator, listAllNotes, removeNote } from './contract.ts';
import { NoteEntity, toNote } from './entity.ts';

/** The console's notes: every account's, one note (a flag's), and removing one (offered). */
export const adminRoutes = [
  handle(listAllNotes, async ({ query }, ctx) => {
    const rows = await ctx.em.find(
      NoteEntity,
      {
        ...(query.accountId ? { accountId: query.accountId } : {}),
        ...(query.cursor ? { id: { $lt: query.cursor } } : {}),
      },
      { orderBy: { id: 'desc' }, limit: query.limit + 1 },
    );
    const items = rows.map((n) => ({ ...toNote(n), accountId: n.accountId }));
    return pageOf(items, query.limit);
  }),
  handle(getNoteForOperator, async ({ params }, ctx) => {
    const note = await ctx.em.findOne(NoteEntity, { id: params.noteId });
    if (!note) throw notFound();
    return { ...toNote(note), accountId: note.accountId };
  }),
  handle(
    removeNote,
    async ({ params }, ctx) => {
      const removed = await ctx.em.nativeDelete(NoteEntity, { id: params.noteId });
      if (!removed) throw notFound();
      return { ok: true as const };
    },
    {
      // What its AI draft shows. Never the note's words: a profile's title is its first words.
      describe: async (_req, ctx) => ({ effects: [ctx.t('notes.effects.remove')], undo: null }),
    },
  ),
];
