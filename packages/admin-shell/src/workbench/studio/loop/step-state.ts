import { stepOwnsFile } from '@buffcore/contracts/workbench';
import type { SaveStep } from '../../app/actions.ts';
import type { ReviewedSave } from './useReviewedSave.ts';

type StepReview = Pick<ReviewedSave, 'phase' | 'files' | 'candidates' | 'other'>;

/**
 * The one save decision for a step. Planning steps know their own unsaved files from the poll:
 * none listed (or a review that offers none, also after a recovered commit) is clean, and a poll
 * that lists one reopens a finished review; Brand's own list offering none is clean too. Every step stays unsaved while one of its own files
 * is left out of the save or cannot be saved here.
 */
export function stepState<R extends StepReview>(
  step: SaveStep,
  unsaved: readonly string[] | undefined,
  review: R | undefined,
  hasContent = true,
  valid = true,
) {
  const owns = (file: string) => stepOwnsFile(step, file);
  const planning = ['brief', 'plan', 'journeys', 'structure'].includes(step);
  const left = review?.other?.filter(owns) ?? [];
  // Protected or secret step files are never offered, so the review leaves them out.
  const blocked = left.some((file) => !review?.candidates.includes(file));
  const offersNone =
    !!review &&
    ['preview', 'changed', 'saved'].includes(review.phase) &&
    !review.files.length &&
    !left.length &&
    !review.candidates.some(owns);
  // Brand has no poll of its own files, but its list (asked for on opening) can offer none.
  const nothing =
    (planning && (review ? offersNone : unsaved?.some(owns) === false)) ||
    (step === 'brand' && offersNone);
  const saved = hasContent && valid && !left.length && (nothing || review?.phase === 'saved');
  return {
    progress: !hasContent
      ? ('not-started' as const)
      : saved
        ? ('saved' as const)
        : ('drafted' as const),
    blocked,
    review:
      nothing || (review?.phase === 'saved' && (left.length > 0 || !valid)) ? undefined : review,
    saved,
    // A save that left its own files out is reread at the next poll, whatever the poll lists.
    reopen:
      planning &&
      (!!unsaved?.some(owns) || !!left.length) &&
      (review?.phase === 'saved' || (!!review && nothing)),
  };
}
