// One step of a plan: the action in words, who it reaches and through which channel, what it
// costs (the AI's and the sending's) and when it runs; its state once the plan runs. Before
// approval a step can be edited or removed. A view: props in, UI out.
import { useT } from '@buffcore/i18n/react';
import { Badge } from '../../components/Badge.tsx';
import { IconButton } from '../../components/IconButton.tsx';
import type { IconName } from '../../components/icons.ts';
import { bodyText, captionText, monoText } from '../../components/styles.ts';
import type { Tone } from '../../components/tone.ts';
import { useFormat } from '../../hooks.ts';
import { StepFacts } from './StepFacts.tsx';
import { StepNotice } from './StepNotice.tsx';
import type { PlanStep, StepState } from './types.ts';

const STATE: Record<Exclude<StepState, 'proposed'>, readonly [Tone, IconName]> = {
  done: ['success', 'circle-check'],
  running: ['info', 'loader-circle'],
  next: ['neutral', 'clock'],
  failed: ['error', 'circle-alert'],
  'not-run': ['neutral', 'circle-help'],
  waiting: ['attention', 'lock'],
  refused: ['error', 'shield-check'],
};

export interface StepRowProps {
  step: PlanStep;
  /** Its place in the plan, from 1. */
  n: number;
  /** Edit and remove are offered only before approval. */
  editable: boolean;
  onEdit?: (id: string) => void;
  onRemove?: (id: string) => void;
  onOpenApprovals?: () => void;
  onRetry?: () => void;
  onContinue?: () => void;
}

const cell = {
  display: 'flex',
  gap: 'var(--space-3)',
  alignItems: 'flex-start',
  padding: 'var(--space-4) 0',
  borderBlockStart: 'var(--border-width-hairline) solid var(--border-hairline)',
} as const;
const number = {
  ...captionText,
  flex: 'none',
  inlineSize: 'var(--control-sm)',
  blockSize: 'var(--control-sm)',
  display: 'grid',
  placeItems: 'center',
  borderRadius: 'var(--radius-pill)',
  border: 'var(--border-width-hairline) solid var(--border-control)',
  color: 'var(--text-strong)',
} as const;

export function StepRow(props: StepRowProps) {
  const { step, n, editable, onEdit, onRemove } = props;
  const t = useT();
  const f = useFormat();
  const state = step.state === 'proposed' ? null : STATE[step.state];
  return (
    <li style={cell}>
      <span style={number}>{f.number(n)}</span>
      <div style={{ display: 'grid', gap: 'var(--space-2)', minWidth: 0, flex: 1 }}>
        <span
          style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}
        >
          <strong style={{ ...bodyText, color: 'var(--text-strong)', overflowWrap: 'anywhere' }}>
            {step.action}
          </strong>
          <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
            {step.actionKey}
          </span>
          {state && (
            <Badge tone={state[0]} icon={state[1]}>
              {t(`admin.assistant.state.${step.state}`)}
            </Badge>
          )}
        </span>
        <span style={{ ...bodyText, color: 'var(--text-muted)' }}>{step.summary}</span>
        {step.state === 'refused' ? null : <StepFacts step={step} />}
        <StepNotice {...props} />
      </div>
      <StepActions step={step} editable={editable} onEdit={onEdit} onRemove={onRemove} />
    </li>
  );
}

function StepActions({
  step,
  editable,
  onEdit,
  onRemove,
}: Pick<StepRowProps, 'step' | 'editable' | 'onEdit' | 'onRemove'>) {
  const t = useT();
  return (
    <>
      {editable && (
        <span style={{ display: 'flex', gap: 'var(--space-1)', flex: 'none' }}>
          {(step.state !== 'refused' || step.canEdit) && (
            <IconButton
              icon="pencil"
              label={t('admin.assistant.editNamed', { action: step.action })}
              onClick={() => onEdit?.(step.id)}
            />
          )}
          <IconButton
            icon="trash-2"
            label={t('admin.assistant.removeNamed', { action: step.action })}
            onClick={() => onRemove?.(step.id)}
          />
        </span>
      )}
    </>
  );
}
