import {
  type AssistantAsk,
  askAssistant,
  getAsk,
  getAssistantPurpose,
} from '@buffcore/contracts/automation';
import { type Ctx, enqueue, handle, notFound } from '@buffcore/server';
import { askView } from './ask-view.ts';
import { AssistantAskEntity } from './entity.ts';
import { planRoutes } from './plan-routes.ts';
import { ASK_JOB, ASSISTANT, receivesOf, requireAssistant } from './purpose.ts';

async function ask(ctx: Ctx, question: string): Promise<AssistantAsk> {
  const operatorId = requireAssistant(ctx).id;
  return ctx.em.transactional(async (em) => {
    const row = em.create(AssistantAskEntity, { operatorId, askText: question });
    await em.flush();
    await enqueue({ ...ctx, em }, ASK_JOB, { askId: row.id }, { key: row.id });
    return askView(row);
  });
}

export const assistantRoutes = [
  ...planRoutes,
  handle(askAssistant, ({ body }, ctx) => ask(ctx, body.question)),
  handle(getAsk, async ({ params }, ctx) => {
    const operatorId = requireAssistant(ctx).id;
    const row = await ctx.em.findOne(AssistantAskEntity, {
      id: params.askId,
      operatorId,
    });
    if (!row) throw notFound();
    return askView(row);
  }),
  handle(getAssistantPurpose, async (_request, ctx) => {
    requireAssistant(ctx);
    return { key: ASSISTANT, receives: [...receivesOf(ctx.app)] };
  }),
];
