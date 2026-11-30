// What the sign-in containers share: the sign-in library's refusals in the reader's words, and one
// step at a time with its error kept for the view.
import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { ApiCallError } from '@buffcore/sdk';
import { useState } from 'react';
import { describeError } from '../../components/states.tsx';

/** The sign-in library answers in its own codes; say them in the reader's words. */
export function authError(t: T, error: unknown): string {
  if (error instanceof ApiCallError) {
    switch (error.code) {
      case 'INVALID_EMAIL_OR_PASSWORD':
      case 'INVALID_PASSWORD':
        return t('admin.signIn.errors.wrongPassword');
      case 'EMAIL_NOT_VERIFIED':
        return t('admin.signIn.errors.emailNotVerified');
      case 'INVALID_CODE':
      case 'INVALID_BACKUP_CODE':
      case 'OTP_HAS_EXPIRED':
        return t('admin.signIn.errors.wrongCode');
      case 'INVALID_TWO_FACTOR_COOKIE':
        return t('admin.signIn.errors.expired');
      case 'ACCOUNT_TEMPORARILY_LOCKED':
      case 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
        return t('admin.signIn.errors.locked');
      // Passkeys required: an operator who has one takes the password route only with a backup code.
      case 'USE_PASSKEY':
        return t('admin.passkey.firstRefused');
    }
    if (error.status === 429) return t('core.errors.rateLimited');
  }
  return describeError(t, error);
}

/** Run one step at a time, keeping its error for the view. */
export function useStep() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(authError(t, e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run, clear: () => setError(undefined), ...(error ? { error } : {}) };
}
