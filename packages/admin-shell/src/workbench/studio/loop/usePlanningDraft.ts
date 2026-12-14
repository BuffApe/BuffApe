import type { NewChat, ReviewStep, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { StudioActions } from '../../app/actions.ts';
import { agentName, workingAgent } from '../../app/agents.ts';
import { newChatFor } from '../../app/chat.ts';
import { briefHasContent } from '../../app/loop.ts';
import { stepWaiting } from '../../app/loop-stage.ts';
import type { StudioPage } from '../types.ts';
import { nextReason } from './SaveStep.tsx';
import { saveDefaults } from './saveDefaults.ts';
import { useListOnArrival, usePlanningSave, viewerCanBuild } from './usePlanningSave.ts';

interface Props {
  state: StudioState;
  page: StudioPage;
  actions: StudioActions;
  /** Sends to a step's chat: `false` when the message did not go. */
  onStep?: (body: NewChat, text: string, fresh?: boolean, quiet?: boolean) => unknown;
}

function planningStep(page: StudioPage): ReviewStep {
  return page === 'structure'
    ? 'structure'
    : page === 'plan'
      ? 'plan'
      : page === 'journeys'
        ? 'journeys'
        : 'brief';
}

function planningContent(state: StudioState, page: StudioPage) {
  return page === 'brief'
    ? briefHasContent(state)
    : page === 'plan'
      ? !!state.plan?.changes.length
      : page === 'structure'
        ? !!state.plan?.structure?.rows.length && !state.plan.structure.problem
        : !!state.plan?.journeys.some((role) => role.names.length);
}

export function usePlanningDraft({ state, page, actions, onStep }: Props) {
  const t = useT();
  const step = planningStep(page);
  const own = state.chats?.filter((chat) => chat.title === step && !chat.change) ?? [];
  const writing = own.some((chat) => chat.state === 'running');
  const draft = usePlanningSave(state, step, actions, writing);
  // Next saves the step itself (one press); a refused save stays on the step and says why.
  const [saveError, setSaveError] = useState<string>();
  // The agent that works this step: its own chat's, or the one planning runs on (as the card says).
  const agent = agentName(own.at(-1)?.agent ?? workingAgent(state, 'planning'));
  useListOnArrival(draft, step, state.plan?.unsaved, viewerCanBuild(state));
  const hasContent = planningContent(state, page);
  draft.why = writing
    ? t('studio.loop.planning.why.writing', { agent })
    : stepWaiting(state, page)
      ? t('studio.loop.planning.why.failed')
      : !hasContent
        ? t('studio.loop.planning.why.empty')
        : nextReason({ ...draft, save: undefined }, t);
  if (saveError) draft.error = saveError;
  if (!hasContent && draft.save?.state === 'saved' && !draft.save.commit) draft.save = undefined;
  const next =
    page === 'brief'
      ? 'plan'
      : page === 'plan'
        ? 'brand'
        : page === 'journeys'
          ? 'structure'
          : 'prototype';
  // Both return the send's promise: the pressed button stays busy until the step's chat answers.
  const onNext =
    !draft.why && onStep
      ? async (label: string) => {
          if (draft.save?.state !== 'saved') {
            setSaveError(undefined);
            const saved = await saveDefaults(actions, step);
            if (!saved.ok) {
              setSaveError(saved.detail ?? t('studio.save.failed'));
              return;
            }
          }
          return onStep(newChatFor(next), label);
        }
      : undefined;
  const send = onStep && ((label: string) => onStep(newChatFor(step), label));
  /** The card's messages to the step's chat; a fix's turn starts no new second look. */
  const say =
    onStep && ((text: string, fresh?: true) => onStep(newChatFor(step), text, fresh, true));
  return { step, draft, hasContent, writing, onNext, send, say, agentName: agent };
}
