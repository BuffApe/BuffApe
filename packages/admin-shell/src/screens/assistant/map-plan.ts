import type {
  AssistantPlanStep,
  AssistantPlan as StoredPlan,
} from '@buffcore/contracts/automation';
import type { T } from '@buffcore/i18n';
import type { AssistantData, AssistantPlan, PlanStep } from './types.ts';

function mapStep(step: AssistantPlanStep, t: T): PlanStep {
  return {
    id: step.id,
    actionKey: step.actionKey,
    action: t('admin.assistant.actionLabel', { action: step.actionKey }),
    summary: step.summary,
    input: step.input,
    fields: (step.fields ?? []).map((field) => {
      const value = (step.input.body as Record<string, unknown> | undefined)?.[field.key];
      return {
        ...field,
        label: t(field.label, { defaultValue: field.label }),
        value: value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value),
      };
    }),
    reach:
      step.recipients === null
        ? null
        : {
            people: step.recipients.length,
            channel: t('admin.assistant.recipients'),
            listed: true,
          },
    aiMicro: 0,
    sendMicro: step.sendMicro,
    when: step.when,
    state: step.state,
    alwaysHuman: step.alwaysHuman,
    canEdit: step.reason === 'bad_input',
    ...(step.state === 'refused'
      ? {
          refusal: {
            field: step.refusal?.field ?? step.actionKey,
            reason: t(`admin.assistant.reason.${step.reason}`, {
              defaultValue: t('admin.assistant.reason.unreachable'),
            }),
          },
        }
      : {}),
    ...(step.failure
      ? {
          failure: {
            what: t(`admin.assistant.failure.${step.failure}`),
            todo: t('admin.assistant.failure.todo'),
          },
        }
      : {}),
    ...(step.ranAt ? { ranAt: step.ranAt } : {}),
  };
}

export function mapPlan(plan: StoredPlan, t: T): Pick<AssistantData, 'plan' | 'audit'> {
  const signature = plan.approval?.signatures[0];
  const people = plan.steps.every((s) => s.recipients !== null)
    ? new Set(plan.steps.flatMap((s) => s.recipients ?? [])).size
    : null;
  const mapped: AssistantPlan = {
    title: plan.title,
    steps: plan.steps.map((s) => mapStep(s, t)),
    people,
    aiMicro: plan.aiMicro,
    listed: true,
    ...(plan.stoppedBy ? { stoppedBy: plan.stoppedBy } : {}),
    ...(signature && plan.approvalId
      ? {
          approvedBy: {
            name: t('admin.assistant.you'),
            at: signature.at,
            id: plan.approvalId,
            self: true,
          },
        }
      : {}),
  };
  return {
    plan: mapped,
    audit: plan.steps
      .filter((s) => s.ranAt)
      .map((s) => ({
        at: s.ranAt ?? '',
        stepId: s.id,
        text: auditText(
          t,
          { action: s.summary, actionKey: s.actionKey, state: s.state },
          plan.approvalId ?? '',
        ),
      })),
  };
}

/** Whole sentences keep the asker's own voice separate from a named operator's. */
export function auditText(
  t: T,
  step: Pick<PlanStep, 'action' | 'actionKey' | 'state'>,
  approval: string,
  operator?: string,
) {
  return t(operator ? 'admin.assistant.auditOther' : 'admin.assistant.auditSelf', {
    action: step.action.trim() || step.actionKey,
    approval,
    // An ICU selector can't hold a hyphen.
    state: step.state === 'not-run' ? 'notRun' : step.state,
    ...(operator ? { operator } : {}),
  });
}
