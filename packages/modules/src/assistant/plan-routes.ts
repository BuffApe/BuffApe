import {
  approvePlan,
  continuePlan,
  discardPlan,
  editStep,
  makePlan,
  removeStep,
  stopPlan,
} from '@buffcore/contracts/automation';
import { type Ctx, handle } from '@buffcore/server';
import { askView } from './ask-view.ts';
import { type AskRow, editable, ownAsk } from './plan-record.ts';
import { approve, continueRun, edit, make, remove } from './plan-service.ts';
import { stop } from './stop-plan.ts';

async function change(ctx: Ctx, askId: string, apply: (ctx: Ctx, row: AskRow) => unknown) {
  return ctx.em.transactional(async (em) => {
    const current = { ...ctx, em };
    const row = await ownAsk(current, askId);
    await apply(current, row);
    await em.flush();
    return askView(row);
  });
}

export const planRoutes = [
  handle(makePlan, ({ params }, ctx) => change(ctx, params.askId, make)),
  handle(editStep, ({ params, body }, ctx) =>
    change(ctx, params.askId, (c, row) => edit(c, row, params.stepId, body)),
  ),
  handle(removeStep, ({ params }, ctx) =>
    change(ctx, params.askId, (_c, row) => remove(row, params.stepId)),
  ),
  handle(approvePlan, ({ params }, ctx) => change(ctx, params.askId, approve)),
  handle(continuePlan, ({ params }, ctx) => change(ctx, params.askId, continueRun)),
  handle(stopPlan, ({ params }, ctx) => change(ctx, params.askId, stop)),
  handle(discardPlan, ({ params }, ctx) =>
    change(ctx, params.askId, (_c, row) => {
      editable(row);
      row.askPlan = null;
    }),
  ),
];
