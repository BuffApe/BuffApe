import {
  type AssistantAsk,
  approvePlan,
  continuePlan,
  discardPlan,
  makePlan,
  stopPlan,
} from '@buffcore/contracts/automation';
import { fieldValues } from './edit-input.ts';
import { PlanEditor } from './PlanEditor.tsx';
import type { AssistantData } from './types.ts';
import type { usePlan } from './use-plan.ts';

export function planControls(
  plans: ReturnType<typeof usePlan>,
  current: AssistantAsk | undefined,
  data: AssistantData,
) {
  return {
    onPlan: current?.answer?.plan?.steps.length ? () => void plans.run(makePlan) : undefined,
    onApprove: plans.pending ? undefined : () => void plans.run(approvePlan),
    onDiscard: () => void plans.run(discardPlan),
    onEdit: (id: string) => {
      const step = data.plan?.steps.find((s) => s.id === id);
      if (step)
        plans.setEditing({
          step,
          values: fieldValues(step),
          when: step.when.kind === 'now' ? 'now' : step.when.at,
        });
    },
    onRemove: (id: string) => void plans.remove(id),
    onContinue: () => void plans.run(continuePlan),
    onStop: () => void plans.run(stopPlan),
    onOpenApprovals: () => {
      const id = current?.plan?.steps.find((s) => s.state === 'waiting')?.waiting?.itemId;
      if (id)
        window.open(`/automation/approvals?item=${encodeURIComponent(id)}`, '_blank', 'noopener');
    },
    overlay: <PlanEditor plans={plans} />,
  };
}
