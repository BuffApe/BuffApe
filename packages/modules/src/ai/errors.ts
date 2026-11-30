import { AppError } from '@buffcore/server';

/** The ai module's refusals in AI › Profiles. Each message key is in `locales/`. */

/** A profile that can't run for the purpose here: `problems` says why (for logs and the API). */
export const profileRefused = (problems: readonly string[]) =>
  new AppError(
    { code: 'profile_refused', status: 409, messageKey: 'ai.errors.profileRefused' },
    { problems },
  );

/** Publishing a draft whose runtime, models, choice or instructions changed, without a comparison. */
export const replayNeeded = new AppError({
  code: 'replay_needed',
  status: 409,
  messageKey: 'ai.errors.replayNeeded',
});

/** Publishing a draft that is the same as the published version. */
export const draftUnchanged = new AppError({
  code: 'draft_unchanged',
  status: 409,
  messageKey: 'ai.errors.draftUnchanged',
});

/** A comparison with nothing to run: no kept logged inputs it may use, and no test set. */
export const replayNoCases = new AppError({
  code: 'replay_no_cases',
  status: 409,
  messageKey: 'ai.errors.replayNoCases',
});

/** Roll back to a version that is no longer the one published before the current one. */
export const rollBackStale = new AppError({
  code: 'roll_back_stale',
  status: 409,
  messageKey: 'ai.errors.rollBackStale',
});
