import { useT } from '@buffcore/i18n/react';
import { Chip } from '../../components/Chip.tsx';
import { useFormat } from '../../hooks.ts';
import type { PlanStep } from './types.ts';

/** The facts about a step, as chips: who, what it costs, when. */
export function StepFacts({ step }: { step: PlanStep }) {
  const t = useT();
  const f = useFormat();
  const when =
    step.when.kind === 'now'
      ? t('admin.assistant.when.now')
      : t('admin.assistant.when.at', { date: f.dateTime(step.when.at) });
  return (
    <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
      <Chip size="sm" icon="users">
        {step.reach === null
          ? t('admin.assistant.reachUnknown')
          : step.reach
            ? step.reach.people === undefined
              ? step.reach.channel
              : t(
                  step.reach.listed ? 'admin.assistant.listedRecipients' : 'admin.assistant.reach',
                  {
                    count: step.reach.people,
                    channel: step.reach.channel,
                  },
                )
            : t('admin.assistant.reachNone')}
      </Chip>
      <Costs step={step} />
      <Chip size="sm" icon="clock">
        {when}
      </Chip>
      {step.alwaysHuman && (
        <Chip size="sm" tone="attention" icon="lock">
          {t('admin.assistant.alwaysHuman')}
        </Chip>
      )}
    </div>
  );
}

function Costs({ step }: { step: PlanStep }) {
  const t = useT();
  const f = useFormat();
  return (
    <>
      {step.aiMicro > 0 && (
        <Chip size="sm" icon="sparkles">
          {t('admin.assistant.costAi', { amount: f.spend(step.aiMicro) })}
        </Chip>
      )}
      {step.sendMicro !== null && step.sendMicro > 0 && (
        <Chip size="sm" icon="send">
          {t('admin.assistant.costSend', { amount: f.spend(step.sendMicro) })}
        </Chip>
      )}
      {step.sendMicro === null && (
        <Chip size="sm" icon="circle-help">
          {t('admin.assistant.sendUnknown')}
        </Chip>
      )}
      {step.sendMicro !== null && step.aiMicro + step.sendMicro === 0 && (
        <Chip size="sm" icon="circle-check">
          {t('admin.assistant.noCharge')}
        </Chip>
      )}
    </>
  );
}
