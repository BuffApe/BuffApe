import type { Chat, NewChat, StudioState } from '@buffcore/contracts/workbench';
import { type ReactNode, useState } from 'react';
import type { StudioActions } from '../../app/actions.ts';
import { agentName } from '../../app/agents.ts';
import { briefProps, journeysProps, planProps } from '../../app/loop.ts';
import { useOneCard } from '../../app/useOneCard.ts';
import type { StudioPage } from '../types.ts';
import { BriefPage } from './BriefPage.tsx';
import { JourneysPage } from './JourneysPage.tsx';
import { OneCard } from './one/OneCard.tsx';
import { PlanPage } from './PlanPage.tsx';
import { StructurePage } from './StructurePage.tsx';
import { usePlanningDraft } from './usePlanningDraft.ts';

interface Props {
  state: StudioState;
  page: StudioPage;
  actions: StudioActions;
  /** The chat the panel shows; the step's own carries its questions and choices. */
  chat?: Chat;
  /** The step's chat was read; `false` while its first read is on its way. */
  chatRead?: boolean;
  onStep?: (body: NewChat, text: string, fresh?: boolean, quiet?: boolean) => unknown;
  onPlay?: (id: string) => void;
  role?: string;
  onRole: (role: string) => void;
}

export function ServedPlanning(props: Props) {
  const { state } = props;
  const planning = usePlanningDraft(props);
  const { step, draft, onNext, send } = planning;
  const own = props.chat?.page === step && !props.chat.change ? props.chat : undefined;
  // The agent that works this step: its own chat's, or the one planning runs on.
  const agent = own ? agentName(own.agent) : planning.agentName;
  const one = useOneCard({
    step,
    actions: props.actions,
    chat: own,
    chatRead: props.chatRead !== false,
    agent,
    hasContent: planning.hasContent,
    writing: planning.writing,
    held: !!state.chats?.some((chat) => !chat.change && chat.state === 'running'),
    read: state,
    draft,
    onNext,
    send: planning.say,
  });
  const card: ReactNode = <OneCard {...one} />;
  if (step === 'structure')
    return (
      <StructurePage
        agent={agent}
        structure={state.plan?.structure}
        problem={state.plan?.structure?.problem}
        journeys={state.plan?.journeys ?? []}
        progress={draft.progress ?? 'not-started'}
        draft={draft}
        onStart={send}
        onNext={onNext}
        onSurface={props.actions.chooseSurface}
        card={card}
      />
    );
  if (step === 'brief') return <ServedBrief {...props} {...planning} card={card} />;
  if (step === 'plan')
    return <ServedPlan state={state} draft={draft} onNext={onNext} card={card} />;
  return (
    <JourneysPage
      sample={journeysProps(state)}
      role={props.role}
      onRole={props.onRole}
      onPlay={props.onPlay}
      onNext={onNext}
      onStart={send}
      draft={draft}
      card={card}
    />
  );
}

type BriefProps = Pick<Props, 'state' | 'actions'> &
  Pick<ReturnType<typeof usePlanningDraft>, 'draft' | 'hasContent' | 'writing' | 'onNext'> & {
    card: ReactNode;
  };
function ServedBrief({ state, actions, draft, hasContent, writing, onNext, card }: BriefProps) {
  const sample = briefProps(state);
  return (
    <BriefPage
      sample={sample}
      notThis={sample.notThis}
      card={card}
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

type PlanProps = Pick<Parameters<typeof PlanPage>[0], 'draft' | 'onNext' | 'card'> & {
  state: StudioState;
};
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
