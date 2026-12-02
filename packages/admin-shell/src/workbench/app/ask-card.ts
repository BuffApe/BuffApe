import type { Chat, StudioState } from '@buffcore/contracts/workbench';
import { useState } from 'react';
import type { AnsweredAsk, TurnControls } from '../studio/frame/panelControls.ts';
import type { StudioActions } from './actions.ts';

/** A person who may answer the agent's permission card: the settings right (the server checks it). */
export function canAnswerAsk(state: StudioState | undefined, actions: StudioActions) {
  const rights = state?.viewer?.rights;
  return (!rights || rights === 'all' || rights.includes('settings')) && !!actions.answerPermission;
}

/**
 * The paused turn's card for the chat, and the person's answer folded while the same turn goes
 * on; another card or the turn's end clears the fold. Absent without the right to answer.
 */
export function useAskCard(
  chat: Chat,
  state: StudioState | undefined,
  actions: StudioActions,
): TurnControls['ask'] {
  const [answered, setAnswered] = useState<AnsweredAsk & { chat: string }>();
  const answer = actions.answerPermission;
  if (!answer || !canAnswerAsk(state, actions) || chat.state !== 'running') return undefined;
  const asking = chat.asking;
  const fold =
    answered?.chat === chat.id && (!asking || asking.id === answered.asking.id)
      ? answered
      : undefined;
  if (!asking && !fold) return undefined;
  return {
    ...(asking ? { asking } : {}),
    ...(fold ? { answered: fold } : {}),
    onAnswer: async (choice) => {
      if (!asking) return '';
      const result = await answer(chat.id, asking.id, choice);
      if (result === true)
        setAnswered({ chat: chat.id, asking, answer: choice, after: chat.messages.length });
      return result;
    },
  };
}
