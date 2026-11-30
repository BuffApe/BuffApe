import { useT } from '@buffcore/i18n/react';
import type { ComponentProps } from 'react';
import { Chip } from '../../../components/Chip.tsx';
import { studioCard } from '../../../components/look.ts';
import { bodyText } from '../../../components/styles.ts';
import { ChoiceCard, row } from './parts.tsx';
import { ReasonButton } from './ReasonButton.tsx';

export function PlanningChoice(props: ComponentProps<typeof ChoiceCard>) {
  const t = useT();
  if (props.onAction) return <ChoiceCard {...props} />;
  const { def, made } = props;
  const selected = def.options.find((option) => option.id === made?.id);
  return (
    <div
      style={{
        ...studioCard,
        padding: 'var(--space-3) var(--space-4)',
        display: 'grid',
        gap: 'var(--space-2)',
      }}
    >
      <p style={{ ...bodyText, margin: 0, fontWeight: 'var(--weight-semibold)' }}>{def.question}</p>
      {selected && (
        <>
          <p style={{ ...row, margin: 0 }}>
            <Chip
              tone={made?.by === 'agent' ? 'brand' : 'neutral'}
              icon={made?.by === 'agent' ? 'sparkles' : 'check'}
              size="sm"
            >
              {t(made?.by === 'agent' ? 'studio.loop.choice.agent' : 'studio.loop.choice.you')}
            </Chip>
            <strong>{selected.label}</strong>
          </p>
          {made?.by === 'agent' && (
            <p style={{ ...bodyText, margin: 0 }}>
              {props.agent}: {def.why}
            </p>
          )}
        </>
      )}
      <WaitingOptions {...props} />
    </div>
  );
}

function WaitingOptions({ def, made }: ComponentProps<typeof ChoiceCard>) {
  const t = useT();
  return (
    <div style={row}>
      {def.options
        .filter((option) => option.id !== made?.id)
        .map((option) => (
          <ReasonButton key={option.id} size="sm" variant="secondary" disabled>
            {made ? t('studio.loop.choice.change', { label: option.label }) : option.label}
          </ReasonButton>
        ))}
      {!made && (
        <ReasonButton size="sm" variant="ghost" icon="sparkles" disabled>
          {t('studio.loop.choice.forMe')}
        </ReasonButton>
      )}
    </div>
  );
}
