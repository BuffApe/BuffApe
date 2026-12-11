// The parts every planning page shares around its card: the quiet "Saved" in the header, the card
// (or, drawn alone, just the step's own), and the heading over the step's document to read.
import type { ReviewStep } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Icon } from '../../../../components/Icon.tsx';
import { studioEyebrow } from '../../../../components/look.ts';
import { captionText } from '../../../../components/styles.ts';
import type { StepDraft } from '../SaveStep.tsx';
import { StepTurn, saveNext } from './StepTurn.tsx';
import { TurnCard } from './TurnCard.tsx';

export function SavedMark({ saved }: { saved: boolean }) {
  const t = useT();
  if (!saved) return null;
  return (
    <span
      role="status"
      style={{
        ...captionText,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 'var(--space-1)',
        paddingBlock: 'var(--space-2)',
      }}
    >
      <Icon name="check" size="var(--icon-sm)" />
      {t('studio.loop.brief.saved')}
    </span>
  );
}

/** The page's card; a page drawn without one (a scene, a test) shows only the step's own. */
export function StepSlot({
  card,
  shown,
  ...step
}: {
  card?: ReactNode;
  /** The step has something to read: its own card has something to ask. */
  shown: boolean;
  step: ReviewStep;
  agent: string;
  draft?: StepDraft;
  why?: string;
  onNext?: (label: string) => void;
}) {
  if (card !== undefined) return card;
  if (!shown && !saveNext(step.draft)) return null;
  return (
    <TurnCard n={1} total={1}>
      <StepTurn {...step} />
    </TurnCard>
  );
}

export function DocHeading({ step }: { step: ReviewStep }) {
  const t = useT();
  return (
    <h2 style={{ ...studioEyebrow, margin: 0, paddingBlockStart: 'var(--space-4)' }}>
      {t(`studio.one.doc.${step}`)}
    </h2>
  );
}
