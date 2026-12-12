import type { ContentSetState } from '@buffcore/contracts/content';
import { AppError } from '@buffcore/server';

/** The content module's refusals. Each message key is in `locales/`. */

export const kindUnknown = new AppError({
  code: 'kind_unknown',
  status: 400,
  messageKey: 'content.errors.kindUnknown',
});

export const itemExists = new AppError({
  code: 'item_exists',
  status: 409,
  messageKey: 'content.errors.itemExists',
});

/** Deleting an item while one of its versions is in a set still open (drafting, QA or review). */
export const itemInSet = new AppError({
  code: 'item_in_set',
  status: 409,
  messageKey: 'content.errors.itemInSet',
});

export const setEmpty = new AppError({
  code: 'set_empty',
  status: 409,
  messageKey: 'content.errors.setEmpty',
});

export const versionNotAddable = new AppError({
  code: 'version_not_addable',
  status: 409,
  messageKey: 'content.errors.versionNotAddable',
});

export const rollBackStale = new AppError({
  code: 'roll_back_stale',
  status: 409,
  messageKey: 'content.errors.rollBackStale',
});

export const sourceNotLive = new AppError({
  code: 'source_not_live',
  status: 409,
  messageKey: 'content.errors.sourceNotLive',
});

/** Taking an item down needs a live version. */
export const itemNotLive = new AppError({
  code: 'not_live',
  status: 409,
  messageKey: 'content.errors.notLive',
});

/** A preview token that is unknown or past its 15 minutes. */
export const previewInvalid = new AppError({
  code: 'preview_invalid',
  status: 401,
  messageKey: 'content.errors.previewInvalid',
});

/** A preview names a profile that isn't a test profile (or no module can say it is). */
export const previewProfile = new AppError({
  code: 'preview_profile',
  status: 400,
  messageKey: 'content.errors.previewProfile',
});

/**
 * Refuse unless the set is in one of the `allowed` states. The message says which state it is
 * in (e.g. "waiting for review"), which explains the refusal whatever the action was.
 */
export function requireState(
  set: { state: ContentSetState },
  ...allowed: readonly ContentSetState[]
): void {
  if (allowed.includes(set.state)) return;
  throw new AppError(
    { code: 'set_state', status: 409, messageKey: `content.errors.setState.${set.state}` },
    { state: set.state },
  );
}
