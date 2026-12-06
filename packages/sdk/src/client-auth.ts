import type { ConfirmDevice } from '@buffcore/contracts/identity';
import { ApiCallError } from './api-error.ts';
import { queryString } from './client-destination.ts';

/** How the client calls the API: its `request`. */
export type Request = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** Sign-in, two-step sign-in and email codes: the sign-in library's endpoints under `/v1/auth`. */
export function authCalls(request: Request) {
  return {
    signIn: (email: string, password: string) =>
      request<{ twoFactorRedirect?: boolean; token?: string }>('POST', '/v1/auth/sign-in/email', {
        email,
        password,
      }),
    /**
     * Confirm a new device with the code emailed after a password sign-in answered 403
     * `confirm_device` (`confirmDeviceOf`); the session is given now. A wrong, expired or used code
     * answers 400 `INVALID_OTP`, and counts toward the address's pause (429 `PASSWORD_LOCKED`).
     */
    confirmDevice: (token: string, code: string) =>
      request<{ token?: string }>('POST', '/v1/auth/sign-in/confirm-device', { token, code }),
    verifyTotp: (code: string, trustDevice = false) =>
      request<{ token?: string }>('POST', '/v1/auth/two-factor/verify-totp', {
        code,
        trustDevice,
      }),
    verifyBackupCode: (code: string) =>
      request<{ token?: string }>('POST', '/v1/auth/two-factor/verify-backup-code', { code }),
    enableTwoFactor: (password: string) =>
      request<{ totpURI: string; backupCodes: string[] }>('POST', '/v1/auth/two-factor/enable', {
        password,
      }),
    verifyEmail: (email: string, otp: string) =>
      request<unknown>('POST', '/v1/auth/email-otp/verify-email', { email, otp }),
    sendEmailCode: (email: string) =>
      request<unknown>('POST', '/v1/auth/email-otp/send-verification-otp', {
        email,
        type: 'email-verification',
      }),
    /** Email a sign-in code (products that offer `email-code`). Says nothing about unknown emails. */
    sendSignInCode: (email: string) =>
      request<unknown>('POST', '/v1/auth/email-otp/send-verification-otp', {
        email,
        type: 'sign-in',
      }),
    signInWithCode: (email: string, otp: string) =>
      request<{ token?: string }>('POST', '/v1/auth/sign-in/email-otp', { email, otp }),
    /** Email a reset code. Same answer for any address; 429 TOO_MANY_CODES after 3 an hour. */
    requestPasswordReset: (email: string) =>
      request<unknown>('POST', '/v1/auth/email-otp/request-password-reset', { email }),
    /** Set a new password with the emailed code. Signs nobody in and ends every session. */
    resetPassword: (email: string, otp: string, password: string) =>
      request<unknown>('POST', '/v1/auth/email-otp/reset-password', { email, otp, password }),
    signOut: () => request<unknown>('POST', '/v1/auth/sign-out', {}),
    /** The consent page (`mcp-server`): a registered MCP client's name, for anyone signed in. */
    oauthClient: (clientId: string) =>
      request<{ client_id: string; client_name?: string }>(
        'GET',
        `/v1/auth/oauth2/public-client${queryString({ client_id: clientId })}`,
      ),
    /**
     * The consent page's answer, with the signed request it was opened with (its query): where
     * to send the person next. 403 `NOT_AN_OPERATOR` unless an operator freshly signed in; a
     * members' client's `accountId` is the account it acts in (403 `NOT_A_MEMBER` if not theirs).
     */
    oauthConsent: (accept: boolean, oauthQuery: string, accountId?: string) =>
      request<{ url: string }>('POST', '/v1/auth/oauth2/consent', {
        accept,
        oauth_query: oauthQuery,
        ...(accountId ? { account_id: accountId } : {}),
      }),
  };
}

/**
 * A password sign-in that waits for its device to be confirmed (`signIn.newDevice: 'confirm'`): the
 * token to confirm with, the ways offered and the code's minutes; null for any other answer.
 */
export function confirmDeviceOf(error: unknown): ConfirmDevice | null {
  if (!(error instanceof ApiCallError) || error.code !== 'confirm_device') return null;
  const details = error.details as Partial<ConfirmDevice> | undefined;
  if (typeof details?.token !== 'string') return null;
  return {
    token: details.token,
    ways: details.ways ?? ['email-code'],
    minutes: details.minutes ?? 10,
  };
}
