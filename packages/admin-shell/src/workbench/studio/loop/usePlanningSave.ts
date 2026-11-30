import type { StudioState } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { SaveStep, StudioActions } from '../../app/actions.ts';
import type { StepDraft } from './SaveStep.tsx';
import { stepState } from './step-state.ts';
import { useReviewedSave } from './useReviewedSave.ts';

/** Every step reviews and confirms through the same save flow. */
export function usePlanningSave(
  state: StudioState,
  step: SaveStep,
  actions: StudioActions,
  writing: boolean,
): StepDraft {
  const t = useT();
  const saveWriting =
    state.chats?.some((chat) => !chat.change && chat.state === 'running') ?? false;
  const files = state.plan?.unsaved;
  const reviewed = useReviewedSave(
    actions,
    step,
    `${step}:${state.product.branch}:${state.plan?.themeFingerprint}:${writing || saveWriting}`,
    writing || saveWriting,
  );
  const status = stepState(
    step,
    files,
    reviewed.review,
    step !== 'structure' || !!state.plan?.structure,
    step !== 'structure' || (!!state.plan?.structure?.rows.length && !state.plan.structure.problem),
  );
  const [polled, setPolled] = useState(files);
  if (polled !== files) {
    setPolled(files);
    if (status.reopen) reviewed.reset();
  }
  const why = status.blocked ? t('studio.save.protectedChanged') : undefined;
  const busy = ['loading', 'saving'].includes(reviewed.review?.phase ?? '');
  return {
    progress: status.progress,
    why,
    error: why,
    writing,
    onSave: reviewed.start,
    review: status.review,
    save: {
      state: saveWriting ? 'writing' : busy ? 'saving' : status.saved ? 'saved' : 'unknown',
      branch: state.product.branch,
      files: reviewed.review?.files ?? [],
      unlisted: !reviewed.review,
      commit: reviewed.review?.commit,
      reviewFirst: true,
    },
  };
}
