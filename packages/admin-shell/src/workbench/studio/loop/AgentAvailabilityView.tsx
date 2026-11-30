// Making an agent ready on this computer: a short sheet with the steps the person takes outside the
// studio (install, sign in), then one check. The studio installs nothing and signs in to nothing.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { bodyText, captionText, monoText } from '../../../components/styles.ts';
import type { AgentRow } from './types.ts';

export type AvailabilityCheck = 'idle' | 'pending' | 'failed' | 'notYet';
export type SetupNeed = 'missing' | 'signin';

const steps = {
  margin: 0,
  paddingInlineStart: 'var(--space-5)',
  display: 'grid',
  gap: 'var(--space-2)',
} as const;

/** The one or two steps for this agent, in the order a person does them. */
function Steps({ agent, need }: { agent: AgentRow; need: SetupNeed }) {
  const t = useT();
  return (
    <ol style={steps}>
      <li>
        <span style={{ ...monoText, overflowWrap: 'anywhere' }}>
          {t(`studio.loop.agents.command.${agent.id}.${need}`)}
        </span>
      </li>
      {need === 'missing' && <li>{t('studio.loop.agents.sheet.signinStep')}</li>}
      <li>{t('studio.loop.agents.sheet.back')}</li>
    </ol>
  );
}

export function AgentSetupSheet({
  agent,
  need,
  check,
  onCheck,
  onClose,
}: {
  agent: AgentRow;
  need: SetupNeed;
  check: AvailabilityCheck;
  onCheck?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const pending = check === 'pending';
  return (
    <Sheet
      title={t(`studio.loop.agents.sheet.${need === 'missing' ? 'install' : 'signin'}`, {
        name: agent.name,
      })}
      onClose={onClose}
      footer={
        <Button
          size="lg"
          loading={pending}
          disabled={!onCheck || pending}
          onClick={onCheck}
          fullWidth
        >
          {t('studio.loop.agents.sheet.check')}
        </Button>
      }
    >
      <div
        style={{ ...bodyText, display: 'grid', gap: 'var(--space-4)', overflowWrap: 'anywhere' }}
      >
        <Steps agent={agent} need={need} />
        {need === 'missing' && <p style={{ margin: 0 }}>{t('studio.loop.agents.sheet.windows')}</p>}
        <p style={{ ...captionText, fontWeight: 'var(--weight-regular)', margin: 0 }}>
          {t('studio.loop.agents.sheet.cli')}
        </p>
        <p role="status" aria-live="polite" style={{ margin: 0, color: 'var(--text-strong)' }}>
          {check === 'pending'
            ? t('studio.loop.availability.pending')
            : check === 'failed'
              ? t('studio.loop.availability.failed')
              : check === 'notYet'
                ? t('studio.loop.agents.sheet.notYet', { name: agent.name })
                : null}
        </p>
      </div>
    </Sheet>
  );
}
