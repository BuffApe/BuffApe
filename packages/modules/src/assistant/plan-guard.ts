import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import { type Ctx, can, findRoute } from '@buffcore/server';
import { asker } from './asker.ts';
import { checkPlan } from './plan.ts';
import { type AskRow, approvalMatches } from './plan-record.ts';

/** Live identity, current policy, current input and the exact signed artifact, before each call. */
export async function stepContext(
  ctx: Ctx,
  row: AskRow,
  step: AssistantPlanStep,
): Promise<Ctx | null> {
  if (!approvalMatches(row)) {
    step.state = 'failed';
    step.failure = 'fingerprint';
    return null;
  }
  const actor = await asker(ctx, row);
  if (!actor) {
    step.state = 'refused';
    step.reason = 'unreachable';
    return null;
  }
  const current = { ...ctx, actor };
  const checked = checkPlan(current, { title: '', steps: [step] })?.steps[0];
  const route = findRoute(ctx.app, step.actionKey)?.route;
  const part = route?.part;
  const id = part ? step.input.params?.[part.param] : undefined;
  const reaches =
    checked &&
    !checked.reason &&
    (await can(
      current,
      step.actionKey,
      part && typeof id === 'string' ? { type: part.type, id } : undefined,
    ));
  if (!reaches) {
    step.state = 'refused';
    step.reason = checked?.reason ?? 'unreachable';
    if (checked?.refusal) step.refusal = checked.refusal;
    return null;
  }
  return current;
}
