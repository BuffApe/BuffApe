import type {
  AssistantAnswer,
  AssistantPlanStep,
  AssistantSendCost,
} from '@buffcore/contracts/automation';
import { uuidv7 } from '@buffcore/db';
import { type Ctx, findRoute } from '@buffcore/server';
import { stepFields } from './step-fields.ts';

/** Only the actual input's recipients count. Absent or unrecognized input means unknown. */
export function recipientsOf(input: AssistantPlanStep['input']): string[] | null {
  const body = input.body as { recipients?: unknown } | undefined;
  if (!body || !Array.isArray(body.recipients)) return null;
  if (!body.recipients.every((r) => typeof r === 'string')) return null;
  return [...new Set(body.recipients)];
}

export function stepFacts(
  ctx: Ctx,
  step: NonNullable<AssistantAnswer['plan']>['steps'][number],
  id = uuidv7(),
): AssistantPlanStep {
  const found = findRoute(ctx.app, step.actionKey);
  const action = found?.route.action;
  const cost = (action as Partial<AssistantSendCost> | undefined)?.sendMicroUsd;
  return {
    ...step,
    id,
    fields: stepFields(ctx, found),
    alwaysHuman: action?.alwaysHuman === true,
    recipients: step.reason ? null : recipientsOf(step.input),
    sendMicro:
      !step.reason && typeof cost === 'number' && Number.isSafeInteger(cost) && cost >= 0
        ? cost
        : null,
  };
}
