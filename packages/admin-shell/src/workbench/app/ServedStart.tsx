import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useContext } from 'react';
import { StartPage } from '../studio/loop/StartPage.tsx';
import { usePlanningDraft } from '../studio/loop/usePlanningDraft.ts';
import type { StudioActions } from './actions.ts';
import { LevelChoiceContext } from './level-choice.tsx';
import { useStartFiles } from './start-files.ts';

type Props = {
  state: StudioState;
  actions: StudioActions;
  onStep?: (body: NewChat, text: string) => unknown;
  onLevel?: StudioActions['level'];
  agentName?: string;
};

export function ServedStart({ state, actions, onStep, onLevel, agentName }: Props) {
  const t = useT();
  const levelChoice = useContext(LevelChoiceContext) ?? undefined;
  const { send } = usePlanningDraft({ state, actions, onStep, page: 'brief' });
  const files = useStartFiles(actions.startSources);
  return (
    <StartPage
      name={state.product.name}
      level={levelChoice ? levelChoice.effective : state.effectiveLevel}
      levelChoice={levelChoice}
      onLevel={onLevel}
      agentName={agentName}
      idea={files.idea}
      files={files.view}
      onStart={
        send &&
        ((idea, name) => {
          const sent = send(name ? t('studio.start.namedIdea', { idea, name }) : idea);
          // The server removes the idea only once the brief's chat exists, so a failed send keeps it.
          void actions.startSources?.started().catch(() => undefined);
          // The button stays busy until the send answers: by then the brief's chat is read and listed,
          // so the page has moved on; a refused send gives the button back.
          return sent;
        })
      }
    />
  );
}
