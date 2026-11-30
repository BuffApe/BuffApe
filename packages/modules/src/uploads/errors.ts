import { AppError } from '@buffcore/server';

/** The uploads module's refusals. Each message key is in `locales/`. */

/** The file's media type isn't one the kind takes. */
export const typeRefused = (types: readonly string[]) =>
  new AppError(
    { code: 'upload_type_refused', status: 415, messageKey: 'uploads.errors.typeRefused' },
    { types: [...types] },
  );

/** The file is over the kind's size cap. */
export const tooLarge = (maxMb: number) =>
  new AppError(
    { code: 'upload_too_large', status: 413, messageKey: 'uploads.errors.tooLarge' },
    { maxMb },
  );

/** The upload has no processed file to read: it is still waiting or processing, or it failed. */
export const notReady = (status: string) =>
  new AppError(
    { code: 'upload_not_ready', status: 409, messageKey: 'uploads.errors.notReady' },
    { status },
  );
