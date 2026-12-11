// A studio page with its conversation: the trouble and notice lines, the page's own waiting
// question, and the pages with their step sends; and the agent panel's turn controls.
import type { StudioState } from '@buffcore/contracts/workbench';
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { Banner } from '../../components/Banner.tsx';
import { QuietPrimary } from '../../components/look.ts';
import type { ControlledAgent } from '../studio/frame/panelControls.ts';
import { WaitingBanner } from '../studio/frame/WaitingBanner.tsx';
import type { StudioPage } from '../studio/types.ts';
import type { studioActions } from './actions.ts';
import { canAnswerAsk } from './ask-card.ts';
import { newChatFor, type useChat } from './chat.ts';
import { StudioPages } from './pages.tsx';
import type { Trouble } from './studio-post.ts';

type Conversation = ReturnType<typeof useChat>;
export function turnPanel(
  agent: ControlledAgent,
  conversation: Conversation,
  onGo: (page: StudioPage) => void,
  t: T,
  reason?: string,
): ControlledAgent {
  const ready = !agent.running && !agent.turn?.unready && !conversation.controls.sending;
  return {
    ...agent,
    note: reason ?? agent.note,
    turn: {
      ...agent.turn,
      ...conversation.controls,
      onAgents: () => onGo('agents'),
      onStop: (confirm) => {
        conversation.controls.composer.onUnqueue?.();
        return conversation.controls.onStop?.(confirm);
      },
      onRetry: ready ? conversation.retry : undefined,
      onSkip: ready
        ? () => conversation.skip(t('studio.frame.turn.permission.continue'))
        : undefined,
      onSay: ready ? conversation.skip : undefined,
    },
  };
}

interface ConversationPageProps {
  every?: number;
  onLevel?: ReturnType<typeof studioActions>['level'];
  selectionGeneration: { current: number };
  workChange?: string;
  setWorkChange: (change?: string) => void;
  state: StudioState;
  page: StudioPage;
  actions: ReturnType<typeof studioActions>;
  conversation: Conversation;
  notice?: string;
  trouble: Trouble | null;
  agentName: string;
  onAnswer: () => void;
  onGo: (page: StudioPage) => void;
}
export function ConversationPage({
  every,
  onLevel,
  state,
  page,
  actions,
  conversation,
  notice,
  trouble,
  agentName,
  onAnswer,
  onGo,
  workChange,
  setWorkChange,
  selectionGeneration,
}: ConversationPageProps) {
  const t = useT();
  // Only this page's own chat, after its turn; a planning step asks in its own card instead.
  const chat = conversation.chat;
  const planning = newChatFor(page).work === 'planning';
  const own = chat.page === page && !planning;
  const waiting = own && chat.state !== 'running' ? chat.waiting : undefined;
  // While the agent's permission card waits in the chat, its answer is the one primary action.
  const asking = chat.state === 'running' && !!chat.asking && canAnswerAsk(state, actions);
  return (
    <>
      {trouble && trouble !== 'offline' && (
        <Banner tone="attention" title={t(`workbench.trouble.${trouble}`)} />
      )}
      {notice && <Banner tone="attention" title={notice} />}
      {waiting && (
        <WaitingBanner agent={agentName} question={waiting.question} onAnswer={onAnswer} />
      )}
      <QuietPrimary value={asking}>
        <StudioPages
          every={every}
          onLevel={onLevel}
          agentName={agentName}
          change={workChange}
          onChange={(change) => {
            conversation.controls.composer.onUnqueue?.();
            conversation.controls.composer.onChange('');
            setWorkChange(change);
          }}
          state={state}
          page={page}
          actions={actions}
          prototypeTurn={page === 'prototype' ? conversation.chat : undefined}
          stepChat={planning ? conversation.chat : undefined}
          stepRead={conversation.read}
          onComment={(text) => void conversation.send(text)}
          onStep={async (body, text, fresh, quiet) => {
            const generation = selectionGeneration.current;
            const sent = await conversation.sendTo(body, text, fresh, quiet);
            if (generation !== selectionGeneration.current) return false;
            // The step's card sends quietly: it never moves a person who went on to another page.
            if (sent && !quiet) {
              if (body.work === 'coding') setWorkChange(body.change);
              onGo(body.page as StudioPage);
            }
            return sent;
          }}
        />
      </QuietPrimary>
    </>
  );
}
