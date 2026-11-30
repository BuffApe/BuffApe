import { createHash } from 'node:crypto';
import { approvalSchema } from '@buffcore/contracts/approvals';
import type { AssistantPlan } from '@buffcore/contracts/automation';
import type { InferEntity } from '@buffcore/db';
import { AppError, type Ctx, notFound } from '@buffcore/server';
import { AssistantAskEntity } from './entity.ts';
import { requireAssistant } from './purpose.ts';

export type AskRow = InferEntity<typeof AssistantAskEntity>;
export const RUN_PLAN = 'assistant.run_plan';

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  return value;
}
export const planArtifact = (plan: AssistantPlan) =>
  JSON.stringify(
    canonical(plan.steps.map(({ actionKey, input, when }) => ({ actionKey, input, when }))),
  );
export const fingerprint = (plan: AssistantPlan) =>
  createHash('sha256').update(planArtifact(plan)).digest('hex');

export function approvalMatches(row: AskRow): boolean {
  const plan = row.askPlan;
  const parsed = approvalSchema.safeParse(plan?.approval);
  if (!plan?.approvalId || !parsed.success || parsed.data.kind !== 'plan') return false;
  const signatures = parsed.data.signatures;
  return (
    signatures.length === 1 &&
    signatures[0]?.agent === undefined &&
    signatures[0]?.by === row.operatorId &&
    signatures[0].fingerprint === fingerprint(plan)
  );
}

export const planConflict = (
  reason:
    | 'not_editable'
    | 'refused'
    | 'not_ready'
    | 'not_decided'
    | 'retention_time'
    | 'locked_input',
) => new AppError({ code: 'conflict', status: 409, messageKey: `assistant.errors.${reason}` });

export async function ownAsk(ctx: Ctx, askId: string): Promise<AskRow> {
  const operatorId = requireAssistant(ctx).id;
  // Every mutation is serialized with approval: an edit cannot race a signature.
  await ctx.em.execute(
    'select id from assistant_asks where id = ? and operator_id = ? for update',
    [askId, operatorId],
  );
  const row = await ctx.em.findOne(
    AssistantAskEntity,
    { id: askId, operatorId },
    { refresh: true },
  );
  if (!row) throw notFound();
  return row;
}

export function editable(row: AskRow): AssistantPlan {
  if (row.askPlan?.stage !== 'planned' || row.askPlan.approval) throw planConflict('not_editable');
  return row.askPlan;
}
