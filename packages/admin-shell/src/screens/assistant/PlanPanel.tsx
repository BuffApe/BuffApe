// The plan: the assistant's answer as steps, with what the whole plan reaches and costs. Approved
// once, it runs step by step as that approval; this panel shows where it is. A view: props in,
// UI out.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { Panel } from '../../components/Panel.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import { useFormat } from '../../hooks.ts';
import { PlanProgress } from './PlanProgress.tsx';
import { StepRow, type StepRowProps } from './StepRow.tsx';
import type { AssistantPlan, PlanStep } from './types.ts';

export type PlanHandlers = Pick<
  StepRowProps,
  'onEdit' | 'onRemove' | 'onOpenApprovals' | 'onRetry' | 'onContinue'
>;

export interface PlanPanelProps extends PlanHandlers {
  plan: AssistantPlan;
}

/** The sums the plan shows before it is approved. */
export function useTotals(steps: readonly PlanStep[], aiMicro?: number | null) {
  const f = useFormat();
  const t = useT();
  const kept = steps.filter((s) => s.state !== 'refused');
  const ai = aiMicro === undefined ? kept.reduce((sum, s) => sum + s.aiMicro, 0) : aiMicro;
  const send = kept.some((s) => s.sendMicro === null)
    ? null
    : kept.reduce((sum, s) => sum + (s.sendMicro ?? 0), 0);
  return {
    steps: kept.length,
    ai: ai === null ? t('admin.assistant.unknown') : f.spend(ai),
    send: send === null ? t('admin.assistant.unknown') : f.spend(send),
  };
}

export function PlanPanel({ plan, ...handlers }: PlanPanelProps) {
  const t = useT();
  return (
    <>
      <PlanProgress plan={plan} />
      {plan.steps.some((s) => s.state === 'waiting') && !plan.stoppedBy && handlers.onContinue && (
        <Button onClick={handlers.onContinue}>{t('admin.assistant.continue')}</Button>
      )}
      <Panel title={plan.title}>
        <ol style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {plan.steps.map((step, i) => (
            <StepRow
              key={step.id}
              step={step}
              n={i + 1}
              editable={!plan.approvedBy}
              {...handlers}
            />
          ))}
        </ol>
        <Totals plan={plan} />
        {!plan.approvedBy && (
          <span style={{ ...captionText, fontWeight: 'var(--weight-regular)' }}>
            {t('admin.assistant.approveHelp')}
          </span>
        )}
      </Panel>
    </>
  );
}

/** The plan's approve button, for the page's action bar. */
export function ApproveButton({ onApprove, steps }: { onApprove: () => void; steps: number }) {
  const t = useT();
  return (
    <Button icon="circle-check" disabled={steps === 0} onClick={onApprove}>
      {t('admin.assistant.approve')}
    </Button>
  );
}

function Totals({ plan }: { plan: AssistantPlan }) {
  const t = useT();
  const totals = useTotals(plan.steps, plan.aiMicro);
  return (
    <span style={{ ...bodyText, color: 'var(--text-strong)' }}>
      {t(
        plan.people === null
          ? 'admin.assistant.totalsUnknown'
          : plan.listed
            ? 'admin.assistant.totalsListed'
            : 'admin.assistant.totals',
        {
          steps: totals.steps,
          people: plan.people ?? 0,
          ai: totals.ai,
          send: totals.send,
        },
      )}
    </span>
  );
}
