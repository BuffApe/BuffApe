import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useContext } from 'react';
import { StartPage } from '../studio/loop/StartPage.tsx';
import { usePlanningDraft } from '../studio/loop/usePlanningDraft.ts';
import type { StudioActions } from './actions.ts';
import { LevelChoiceContext } from './level-choice.tsx';

type Props = {
  state: StudioState;
  actions: StudioActions;
  onStep?: (body: NewChat, text: string) => void;
  onLevel?: StudioActions['level'];
};

export function ServedStart({ state, actions, onStep, onLevel }: Props) {
  const t = useT();
  const levelChoice = useContext(LevelChoiceContext) ?? undefined;
  const { send } = usePlanningDraft({ state, actions, onStep, page: 'brief' });
  return (
    <StartPage
      name={state.product.name}
      level={levelChoice ? levelChoice.effective : state.effectiveLevel}
      levelChoice={levelChoice}
      onLevel={onLevel}
      onStart={
        send && ((idea, name) => send(name ? t('studio.start.namedIdea', { idea, name }) : idea))
      }
    />
  );
}
