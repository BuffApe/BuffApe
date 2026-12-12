import { AppError } from '@buffcore/server';

/** The records' refusals. Each message key is in `locales/`. */

/** Another record holds this path in this language; `details.path` names it. */
export const pathTaken = (path: string) =>
  new AppError(
    { code: 'path_taken', status: 409, messageKey: 'publish.errors.pathTaken' },
    { path },
  );

/** The kind isn't a record kind (a piece or the product declares those). */
export const notARecordKind = new AppError({
  code: 'kind_unknown',
  status: 400,
  messageKey: 'publish.errors.notARecordKind',
});

/** The draft named is no longer the record's draft: another save or publish came first. */
export const draftStale = new AppError({
  code: 'draft_stale',
  status: 409,
  messageKey: 'publish.errors.draftStale',
});

/** Publishing or scheduling needs a draft. */
export const noDraft = new AppError({
  code: 'no_draft',
  status: 409,
  messageKey: 'publish.errors.noDraft',
});

/** Unpublishing needs a live version. */
export const notLive = new AppError({
  code: 'not_live',
  status: 409,
  messageKey: 'publish.errors.notLive',
});
