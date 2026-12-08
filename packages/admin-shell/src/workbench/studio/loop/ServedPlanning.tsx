import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { StudioActions } from '../../app/actions.ts';
import { briefProps, journeysProps, planProps } from '../../app/loop.ts';
import type { StudioPage } from '../types.ts';
import { BriefPage } from './BriefPage.tsx';
import { JourneysPage } from './JourneysPage.tsx';
import { PlanPage } from './PlanPage.tsx';
import { StructurePage } from './StructurePage.tsx';
import { usePlanningDraft } from './usePlanningDraft.ts';

interface Props {
  state: StudioState;
  page: StudioPage;
  actions: StudioActions;
  onStep?: (body: NewChat, text: string) => void;
  onPlay?: (id: string) => void;
  role?: string;
  onRole: (role: string) => void;
}

export function ServedPlanning(props: Props) {
  const { state } = props;
  const planning = usePlanningDraft(props);
  const { step, draft, onNext, send } = planning;
  if (step === 'structure')
    return (
      <StructurePage
        agent={briefProps(state).product.agent.name}
        structure={state.plan?.structure}
        problem={state.plan?.structure?.problem}
        journeys={state.plan?.journeys ?? []}
        progress={draft.progress ?? 'not-started'}
        draft={draft}
        onStart={send}
        onNext={onNext}
        onSurface={props.actions.chooseSurface}
      />
    );
  if (step === 'brief') return <ServedBrief {...props} {...planning} />;
  if (step === 'plan') return <ServedPlan state={state} draft={draft} onNext={onNext} />;
  return (
    <JourneysPage
      sample={journeysProps(state)}
      role={props.role}
      onRole={props.onRole}
      onPlay={props.onPlay}
      onNext={onNext}
      onStart={send}
      draft={draft}
    />
  );
}

type BriefProps = Pick<Props, 'state' | 'actions'> &
  Pick<ReturnType<typeof usePlanningDraft>, 'draft' | 'hasContent' | 'writing' | 'onNext' | 'send'>;
function ServedBrief({ state, actions, draft, hasContent, writing, onNext, send }: BriefProps) {
  const t = useT();
  const sample = briefProps(state);
  return (
    <BriefPage
      sample={sample}
      notThis={sample.notThis}
      onAddNot={send && ((line) => send(t('studio.start.not.request', { line })))}
      onEditNot={send && ((line, to) => send(t('studio.start.not.editRequest', { line, to })))}
      level={state.effectiveLevel}
      saved={hasContent && draft.save?.state === 'saved'}
      firstRead={hasContent && draft.save?.state === 'saved' ? undefined : actions.firstRead}
      draft={draft}
      onNext={onNext}
      onAnswer={actions.answerInChat}
      questionControls={
        actions.chooseQuestion
          ? {
              choices: actions.questionChoices,
              onChoose: actions.chooseQuestion,
              busy: actions.questionBusy ?? writing,
            }
          : undefined
      }
    />
  );
}

type PlanProps = Pick<Parameters<typeof PlanPage>[0], 'draft' | 'onNext'> & { state: StudioState };
function ServedPlan({ state, ...props }: PlanProps) {
  const [opened, setOpened] = useState<string>();
  const change = state.plan?.changes.find((change) => change.id === opened);
  const open = change?.file
    ? {
        ...change,
        file: change.file,
        steps: change.steps ?? [],
        checks: [...new Set([...(change.checks ?? []), ...(change.done ?? [])])],
      }
    : undefined;
  return (
    <PlanPage
      {...props}
      sample={planProps(state)}
      open={open}
      readable={state.plan?.changes.filter((change) => change.file).map((change) => change.id)}
      onOpen={(id) => setOpened((old) => (old === id ? undefined : id))}
    />
  );
}
