import { AssistantOutput, type AssistantRead } from '@buffcore/contracts/automation';
import type { InferEntity } from '@buffcore/db';
import type { Ctx, JobDef } from '@buffcore/server';
import { agent } from '../ai/index.ts';
import { toolDescription, toolInput } from '../automation/index.ts';
import { asker } from './asker.ts';
import { AssistantAskEntity } from './entity.ts';
import { checkPlan } from './plan.ts';
import { ASK_JOB, ASSISTANT } from './purpose.ts';
import { assistantRoutes, assistantTools } from './tools.ts';

type AskRow = InferEntity<typeof AssistantAskEntity>;
function fail(row: AskRow, failure: 'asker_gone' | 'ai_unavailable') {
  row.state = 'failed';
  row.askAnswer = { failure };
  row.answeredAt = new Date();
}

async function answer(ctx: Ctx, row: AskRow): Promise<void> {
  const reads: AssistantRead[] = [];
  try {
    const actions = assistantRoutes(ctx)
      .filter(({ route }) => route.action)
      .map(({ key, route }) => ({
        actionKey: key,
        description: toolDescription(route),
        input: toolInput(route).toJSONSchema({ io: 'input', unrepresentable: 'any' }),
      }));
    const result = await agent<AssistantOutput | null>(ctx, {
      purpose: ASSISTANT,
      input: { question: row.askText, actions },
      tools: assistantTools(ctx, reads),
      personId: row.operatorId,
      refs: { ask: row.id },
    });
    row.callId = result.callId;
    if (result.status !== 'ok' || !result.output) return fail(row, 'ai_unavailable');
    const output = AssistantOutput.parse(result.output);
    row.askAnswer = { text: output.text, reads, plan: checkPlan(ctx, output.plan) };
    row.state = 'answered';
    row.answeredAt = new Date();
  } catch {
    fail(row, 'ai_unavailable');
  }
}

export const assistantJob: JobDef = {
  name: ASK_JOB,
  async run(payload, ctx) {
    const { askId } = payload as { askId: string };
    const row = await ctx.em.findOne(AssistantAskEntity, { id: askId });
    if (row?.state !== 'asking') return;
    const actor = await asker(ctx, row);
    if (!actor) fail(row, 'asker_gone');
    else await answer({ ...ctx, actor }, row);
    await ctx.em.flush();
  },
};
