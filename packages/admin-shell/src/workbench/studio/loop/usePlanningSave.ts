import { type StudioState, stepOwnsFile } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { useEffect, useState } from 'react';
import type { SaveStep, StudioActions } from '../../app/actions.ts';
import type { StepDraft } from './SaveStep.tsx';
import { stepState } from './step-state.ts';
import { useReviewedSave } from './useReviewedSave.ts';

/** Every step saves through the same one-click flow: its files list themselves, then one Save. */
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

/** Saving and listing a step's files need the `build` right; a local studio has every right. */
export function viewerCanBuild(state: Pick<StudioState, 'viewer'>): boolean {
  const rights = state.viewer?.rights;
  return !rights || rights === 'all' || rights.includes('build');
}

/**
 * One click saves (0.8.42): on a step page, the step's own unsaved files list themselves, ticked,
 * so the person's one Save commits them. A page calls it beside its save; the save hook alone
 * lists nothing until asked, and a viewer without the `build` right is never asked for a list.
 */
export function useListOnArrival(
  draft: StepDraft,
  step: SaveStep,
  unsaved: readonly string[] | undefined,
  canBuild: boolean,
) {
  const listFiles =
    canBuild &&
    !!draft.save?.unlisted &&
    !draft.writing &&
    draft.save.state !== 'writing' &&
    !!unsaved?.some((file) => stepOwnsFile(step, file));
  const { onSave } = draft;
  // biome-ignore lint/correctness/useExhaustiveDependencies: list once each time it becomes needed.
  useEffect(() => {
    if (listFiles) onSave?.();
  }, [listFiles]);
}

/**
 * Brand's one click: the poll has no unsaved-files signal for its design files, so the page asks
 * the server for its list once when it opens, and again when its files change (a new theme
 * fingerprint or a finished turn opens a fresh review). A list offering none reads as saved.
 */
export function useListOnOpen(draft: StepDraft | undefined, canBuild: boolean) {
  const listFiles =
    canBuild && !!draft?.save?.unlisted && !draft.writing && draft.save.state !== 'writing';
  const onSave = draft?.onSave;
  // biome-ignore lint/correctness/useExhaustiveDependencies: list once each time it becomes needed.
  useEffect(() => {
    if (listFiles) onSave?.();
  }, [listFiles]);
}
