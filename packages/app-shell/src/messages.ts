import type { T } from '@buffcore/i18n';
import { ApiCallError } from '@buffcore/sdk';

const WRONG_PASSWORD = ['INVALID_EMAIL_OR_PASSWORD', 'INVALID_EMAIL', 'INVALID_PASSWORD'];
const WRONG_CODE = ['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS'];

/** A failed call as one sentence for a person, in their language. */
export function errorText(error: unknown, t: T): string {
  if (!(error instanceof ApiCallError)) return t('shell.offline');
  if (error.status === 429) return t('core.errors.rateLimited');
  if (WRONG_PASSWORD.includes(error.code)) return t('shell.signIn.wrong');
  if (WRONG_CODE.includes(error.code)) return t('shell.signIn.wrongCode');
  if (error.code === 'USE_PASSWORD') return t('shell.signIn.usePassword');
  if (error.code === 'preview_invalid') return t('shell.preview.ended');
  return error.text(t);
}

/** The API answered "not signed in". */
export const isSignedOut = (error: unknown) =>
  error instanceof ApiCallError && error.status === 401;
