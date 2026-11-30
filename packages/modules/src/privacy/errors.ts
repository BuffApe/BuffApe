import { AppError } from '@buffcore/server';

/** The privacy module's refusals. Each message key is in `locales/`. */

/** Cancel on an export, a deletion that has run or was cancelled, or one whose hold is over. */
export const notCancellable = new AppError({
  code: 'not_cancellable',
  status: 409,
  messageKey: 'privacy.errors.notCancellable',
});

/** Downloading an export that is still being made, or that failed. */
export const exportNotReady = new AppError({
  code: 'export_not_ready',
  status: 409,
  messageKey: 'privacy.errors.exportNotReady',
});

/** Downloading an export past its days: its file is gone. */
export const exportExpired = new AppError({
  code: 'export_expired',
  status: 410,
  messageKey: 'privacy.errors.exportExpired',
});
