import type { NewChat, StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import type { StudioActions } from '../../app/actions.ts';
import { newChatFor } from '../../app/chat.ts';
import { briefHasContent, briefProps } from '../../app/loop.ts';
import { stepWaiting } from '../../app/loop-stage.ts';
import type { StudioPage } from '../types.ts';
import { nextReason } from './SaveStep.tsx';
import { useListOnArrival, usePlanningSave, viewerCanBuild } from './usePlanningSave.ts';

interface Props {
  state: StudioState;
  page: StudioPage;
  actions: StudioActions;
  onStep?: (body: NewChat, text: string) => void;
}

function planningStep(page: StudioPage) {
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
  const writing =
    state.chats?.some((chat) => chat.title === step && !chat.change && chat.state === 'running') ??
    false;
  const draft = usePlanningSave(state, step, actions, writing);
  useListOnArrival(draft, step, state.plan?.unsaved, viewerCanBuild(state));
  const hasContent = planningContent(state, page);
  draft.why = writing
    ? t('studio.loop.planning.why.writing', { agent: briefProps(state).product.agent.name })
    : stepWaiting(state, page)
      ? t('studio.loop.planning.why.failed')
      : !hasContent
        ? t('studio.loop.planning.why.empty')
        : nextReason(draft, t);
  if (!hasContent && draft.save?.state === 'saved' && !draft.save.commit) draft.save = undefined;
  const next =
    page === 'brief'
      ? 'plan'
      : page === 'plan'
        ? 'brand'
        : page === 'journeys'
          ? 'structure'
          : 'prototype';
  const onNext =
    !draft.why && onStep ? (label: string) => onStep(newChatFor(next), label) : undefined;
  const send = onStep && ((label: string) => onStep(newChatFor(step), label));
  return { step, draft, hasContent, writing, onNext, send };
}
