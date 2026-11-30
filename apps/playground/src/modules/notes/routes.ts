import { run } from '@buffcore/modules/ai';
import { emit } from '@buffcore/modules/events';
import { startSession } from '@buffcore/modules/realtime';
import { findUpload } from '@buffcore/modules/uploads';
import { AppError, type Ctx, callerAccountId, handle, pageOf } from '@buffcore/server';
import { adminRoutes } from './admin-routes.ts';
import { countNotes, createNote, deleteNote, listNotes, startTitles } from './contract.ts';
import { NoteEntity, toNote } from './entity.ts';
import { flagTestPhrase } from './flags.ts';
import { machineRoutes } from './machine.ts';

const imageNotFound = new AppError({
  code: 'image_not_found',
  status: 404,
  messageKey: 'notes.errors.imageNotFound',
});

/** An image must be a `note_image` upload in the note's account (a profile's: its own). */
async function checkImage(ctx: Ctx, accountId: string, imageId: string | undefined, lock = false) {
  if (!imageId) return null;
  const found = await findUpload(ctx.em, imageId, { lock });
  const upload = found?.kind === 'note_image' ? found : null;
  const profileId = ctx.actor?.kind === 'profile' ? ctx.actor.id : undefined;
  const mine = upload?.accountId === accountId && (!profileId || upload.profileId === profileId);
  if (!mine) throw imageNotFound;
  return imageId;
}

/** A member's note gets AI's title; a profile's, its first words, so no model sees them. */
async function titleOf(ctx: Ctx, body: string) {
  if (ctx.actor?.kind === 'profile') {
    const words = body.split(/\s+/).slice(0, 6).join(' ');
    return { title: words.length > 60 ? `${words.slice(0, 59)}…` : words, titled: false };
  }
  // Recorded under the member (a pseudonymous reference), so deleting them re-keys the call.
  const personId = ctx.actor?.id;
  const title = await run<string>(ctx, {
    purpose: 'notes.title',
    input: { body },
    ...(personId ? { personId } : {}),
  });
  return { title: title.output, titled: !title.fallbackUsed };
}

export const routes = [
  handle(listNotes, async ({ query }, ctx) => {
    const accountId = callerAccountId(ctx);
    if (!accountId) return { items: [], nextCursor: null };
    const rows = await ctx.em.find(
      NoteEntity,
      { accountId, ...(query.cursor ? { id: { $lt: query.cursor } } : {}) },
      { orderBy: { id: 'desc' }, limit: query.limit + 1 },
    );
    return pageOf(rows.map(toNote), query.limit);
  }),
  handle(countNotes, async (_req, ctx) => {
    const accountId = callerAccountId(ctx);
    return { count: accountId ? await ctx.em.count(NoteEntity, { accountId }) : 0 };
  }),
  handle(createNote, async ({ body }, ctx) => {
    const accountId = callerAccountId(ctx);
    if (!accountId) throw new AppError('forbidden');
    await checkImage(ctx, accountId, body.imageId);
    const { title, titled } = await titleOf(ctx, body.body);
    const profileId = ctx.actor?.kind === 'profile' ? ctx.actor.id : null;
    // The note, any flag it raises and its event commit together; the event's subscriber
    // (`notes.ready`) runs on the worker once they have.
    const note = await ctx.em.transactional(async (em) => {
      const imageId = await checkImage({ ...ctx, em }, accountId, body.imageId, true);
      const made = em.create(NoteEntity, { accountId, profileId, title, body: body.body, imageId });
      await em.flush();
      await flagTestPhrase({ ...ctx, em }, made);
      const subject = { type: 'note', id: made.id };
      await emit({ ...ctx, em }, 'note_created', { subject, props: { titled } });
      return made;
    });
    return toNote(note);
  }),
  handle(startTitles, (_, ctx) => startSession(ctx)),
  // The rights step (W9) checked the caller holds this right on the note's account, or the note.
  handle(deleteNote, async ({ params }, ctx) => {
    await ctx.em.nativeDelete(NoteEntity, { id: params.noteId });
    return { ok: true as const };
  }),
  ...adminRoutes,
  ...machineRoutes,
];
