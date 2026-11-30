import { useT } from '@buffcore/i18n/react';
import { useId, useState } from 'react';
import { Button } from '../../../components/Button.tsx';
import { SavedPlanDetail } from './SavedPlanDetail.tsx';
import type { JourneyDef } from './types.ts';

/** Opening a saved journey only changes its local reading state. */
export function JourneyDetail({ journey }: { journey: JourneyDef }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Button
        size="lg"
        variant="secondary"
        aria-expanded={open}
        aria-controls={id}
        style={{
          alignSelf: 'start',
          maxInlineSize: '100%',
          whiteSpace: 'normal',
          height: 'auto',
          minBlockSize: 'var(--control-lg)',
          paddingBlock: 'var(--space-2)',
        }}
        onClick={() => setOpen((value) => !value)}
      >
        {t(`studio.loop.planning.detail.${open ? 'closeJourney' : 'openJourney'}`)}
      </Button>
      {open && (
        <SavedPlanDetail
          id={id}
          kind="journey"
          truncated={journey.truncated}
          file={journey.file ?? 'plan/journeys.md'}
          sections={{
            base: journey.base ? [journey.base] : [],
            steps: journey.steps,
            alternate: journey.alternate,
            failure: journey.failure,
            branches: journey.branches,
            end: journey.end ? [journey.end] : [],
          }}
        />
      )}
    </>
  );
}
