import type { WsMessage } from '@buffcore/contracts';
import { defineTool, stream } from '@buffcore/modules/ai';
import type { LiveSession } from '@buffcore/modules/realtime';
import { type Ctx, callerAccountId } from '@buffcore/server';
import { z } from 'zod';
import { type titleAsk, titleDone, titlePiece } from './contract.ts';
import { NoteEntity } from './entity.ts';

/** The model may look at the member's latest titles, so a new one doesn't repeat them. */
const recentTitles = (ctx: Ctx) =>
  defineTool({
    description: "The titles of the member's five latest notes.",
    input: z.object({}),
    run: async () => {
      // A profile's notes never reach a model.
      const accountId = ctx.actor?.kind === 'member' ? callerAccountId(ctx) : undefined;
      if (!accountId) return [];
      const rows = await ctx.em.find(NoteEntity, { accountId }, { orderBy: { id: 'desc' } });
      return rows.slice(0, 5).map((n) => n.title);
    },
  });

/**
 * "Suggest a title": `notes.title` streamed with its tool, each piece sent on the session as it
 * arrives, then the whole title. Switched off or failing, the purpose's fallback answers, and
 * `title.done` says so. The call is listed under the session in AI › Calls (`ref`).
 */
export async function suggestTitle(
  ctx: Ctx,
  session: LiveSession,
  ask: WsMessage<typeof titleAsk>,
): Promise<void> {
  const result = await stream(ctx, {
    purpose: 'notes.title',
    input: { body: ask.text },
    tools: { recent_titles: recentTitles(ctx) },
    onText: (text) => void session.send(titlePiece, { text }),
    refs: { session: session.id },
    ...(ctx.actor ? { personId: ctx.actor.id } : {}),
  });
  await session.send(titleDone, { title: result.text, fallback: result.fallbackUsed });
}
