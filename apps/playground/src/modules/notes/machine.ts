// A note's machine (`machine-keys`, CONNECT.md): a machine key the note's account holds for one
// note signs a machine in, say a screen that shows it, and the machine reads that note and no
// other. The route names the kind; the handler checks the part, since a machine holds no right.
import { route, zId } from '@buffcore/contracts';
import { requireMachinePart } from '@buffcore/modules/connect';
import { callerAccountId, handle, notFound } from '@buffcore/server';
import { z } from 'zod';
import { NoteEntity } from './entity.ts';

export const readNoteAsMachine = route({
  method: 'GET',
  path: '/v1/notes/:noteId/machine',
  params: z.object({ noteId: zId }),
  response: z.object({ id: zId, title: z.string(), createdAt: z.iso.datetime() }),
  actors: ['machine'],
  name: 'read_note_as_machine',
  description:
    'The note a machine key is for, read by its machine: its title and when it was written, never its text. Any other caller is refused.',
  closedBecause: 'Only the scoped machine actor may read this',
});

export const machineRoutes = [
  handle(readNoteAsMachine, async ({ params }, ctx) => {
    await requireMachinePart(ctx, { type: 'note', id: params.noteId });
    const note = await ctx.em.findOne(NoteEntity, {
      id: params.noteId,
      accountId: callerAccountId(ctx) ?? null,
    });
    if (!note) throw notFound();
    return { id: note.id, title: note.title, createdAt: note.createdAt.toISOString() };
  }),
];
