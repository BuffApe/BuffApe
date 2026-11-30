import { emit } from '@buffcore/modules/events';
import { AppError, callerAccountId, handle, notFound, pageOf } from '@buffcore/server';
import { closeFeedback, listFeedback, sendFeedback } from './contract.ts';
import { FeedbackEntity, toItem } from './entity.ts';

export const routes = [
  // A member's feedback and its event commit together.
  handle(sendFeedback, async ({ body }, ctx) => {
    const accountId = callerAccountId(ctx);
    if (ctx.actor?.kind !== 'member' || !accountId) throw new AppError('forbidden');
    const userId = ctx.actor.id;
    const item = await ctx.em.transactional(async (em) => {
      const made = em.create(FeedbackEntity, { accountId, userId, feedbackText: body.text });
      await em.flush();
      await emit({ ...ctx, em }, 'feedback.sent', { subject: { type: 'feedback', id: made.id } });
      return made;
    });
    return { id: item.id, sentAt: item.sentAt.toISOString() };
  }),

  handle(listFeedback, async ({ query }, ctx) => {
    const rows = await ctx.em.find(
      FeedbackEntity,
      query.cursor ? { id: { $lt: query.cursor } } : {},
      { orderBy: { id: 'desc' }, limit: query.limit + 1 },
    );
    return pageOf(rows.map(toItem), query.limit);
  }),

  // Closing a closed one changes nothing, so a retried call is safe.
  handle(
    closeFeedback,
    async ({ params }, ctx) => {
      const item = await ctx.em.findOne(FeedbackEntity, { id: params.itemId });
      if (!item) throw notFound();
      if (!item.closedAt) {
        item.closedAt = new Date();
        await ctx.em.flush();
      }
      return { ok: true as const };
    },
    {
      describe: async (_req, ctx) => ({
        effects: [ctx.t('feedback.effects.close')],
        undo: null,
      }),
    },
  ),
];
