import { isDeepStrictEqual } from 'node:util';
import type { AssistantPlanStep } from '@buffcore/contracts/automation';
import { type AskRow, planConflict } from './plan-record.ts';

export const retentionEnd = (row: AskRow) => row.createdAt.getTime() + 30 * 86_400_000;
export function checkTime(row: AskRow, when: AssistantPlanStep['when']) {
  if ((when.kind === 'at' ? Date.parse(when.at) : Date.now()) > retentionEnd(row))
    throw planConflict('retention_time');
}

/** The sheet edits declared body fields. Addressing and unseen input stay exactly as shown. */
export function checkEditedInput(step: AssistantPlanStep, input: AssistantPlanStep['input']) {
  const before = (step.input.body ?? {}) as Record<string, unknown>;
  const after = (input.body ?? {}) as Record<string, unknown>;
  const keys = new Set(step.fields?.map((f) => f.key) ?? []);
  const unseen = (body: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(body).filter(([k]) => !keys.has(k)));
  if (
    !isDeepStrictEqual(step.input.params, input.params) ||
    !isDeepStrictEqual(step.input.query, input.query) ||
    !isDeepStrictEqual(unseen(before), unseen(after))
  )
    throw planConflict('locked_input');
}
