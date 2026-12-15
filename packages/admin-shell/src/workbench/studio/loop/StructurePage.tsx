import type { FirstSurface } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Banner } from '../../../components/Banner.tsx';
import { Button } from '../../../components/Button.tsx';
import { Page } from '../../../components/Page.tsx';
import { DocHeading, SavedMark, StepSlot } from './one/StepParts.tsx';
import { TwoColumns } from './parts.tsx';
import { nextReason, type StepDraft } from './SaveStep.tsx';
import { StructureFile } from './StructurePreview.tsx';
import { StructurePrompts } from './StructurePrompts.tsx';
import { SurfaceChoice } from './SurfaceChoice.tsx';

export interface StructurePlan {
  rows: readonly {
    section: string;
    screen: string;
    who: string;
    place: string;
    main: boolean;
    /** The change that adds this first screen, while its route does not exist yet. */
    planned?: string;
  }[];
  notes: readonly string[];
  /** Which surface comes first; absent, desktop. */
  surface?: FirstSurface;
}
export interface StructurePageProps {
  agent: string;
  structure?: StructurePlan | null;
  journeys: readonly { role: string; names: readonly string[] }[];
  draft?: StepDraft;
  progress: 'not-started' | 'drafted' | 'saved';
  problem?: string;
  onStart?: (label: string) => void;
  onNext?: (label: string) => void;
  /** The person's answer to Which surface comes first, kept in the structure file. */
  onSurface?: (surface: FirstSurface) => void;
  /** The step's "Your turn" card; drawn without one, the page shows only the step's own. */
  card?: ReactNode;
  /** Sends the file's problem to the step's agent; unset while it works or when no chat can start. */
  onFix?: () => unknown;
}

/** Structure describes navigation intent; planning chat writes the file, the shared save commits it. */
export function StructurePage(props: StructurePageProps) {
  const { agent, structure, draft, progress, problem, onNext } = props;
  const t = useT();
  const why =
    problem ||
    nextReason(draft, t) ||
    (progress !== 'saved' ? t('studio.structure.wait') : undefined);
  return (
    <Page
      crumbs={[t('studio.frame.rail.step', { n: 5 }), t('studio.frame.page.structure')]}
      title={t('studio.structure.title')}
      sub={t('studio.structure.sub')}
      actions={<SavedMark saved={progress === 'saved'} />}
    >
      {progress !== 'saved' && (
        <Badge tone="neutral" style={{ justifySelf: 'start', alignSelf: 'flex-start' }}>
          {t(`studio.structure.state.${progress}`)}
        </Badge>
      )}
      <StepSlot
        card={props.card}
        shown={progress !== 'not-started'}
        step="structure"
        agent={agent}
        draft={draft}
        why={why}
        onNext={onNext}
      />
      {problem && (
        <Banner
          tone="error"
          action={
            props.onFix && (
              <Button variant="secondary" size="sm" onClick={() => void props.onFix?.()}>
                {t('studio.structure.fix', { agent })}
              </Button>
            )
          }
        >
          {problem}
        </Banner>
      )}
      {progress !== 'not-started' && <DocHeading step="structure" />}
      <TwoColumns
        main={
          <>
            <SurfaceChoice
              surface={structure?.surface}
              drafted={!!structure && !problem}
              onSurface={props.onSurface}
            />
            <StructurePrompts {...props} />
          </>
        }
        side={<StructureFile structure={structure} problem={problem} />}
      />
    </Page>
  );
}
