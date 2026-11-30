import { AppError } from '@buffcore/server';

/** The consent module's refusals. Each message key is in `locales/`. */

const refusal = (code: string, status: number, key: string) =>
  new AppError({ code, status, messageKey: `consent.errors.${key}` });

export const kindUnknown = refusal('consent_kind_unknown', 400, 'kindUnknown');
/** The kind is about a profile and none was named. */
export const profileNeeded = refusal('consent_profile_needed', 400, 'profileNeeded');
/** The kind is about the whole account, and a profile was named. */
export const profileUnexpected = refusal('consent_profile_unexpected', 400, 'profileUnexpected');
/** The kind doesn't accept the method, or it is the test method in production. */
export const methodRefused = refusal('consent_method_refused', 400, 'methodRefused');
/** No live version of the text in that language. */
export const textUnavailable = refusal('consent_text_unavailable', 409, 'textUnavailable');
/** The text read is no longer the live version: read the new one first. */
export const textChanged = refusal('consent_text_changed', 409, 'textChanged');
/** A record of this kind is already in force for this account or profile. */
export const alreadyGiven = refusal('consent_given', 409, 'alreadyGiven');
export const alreadyWithdrawn = refusal('consent_withdrawn', 409, 'alreadyWithdrawn');

/** The method didn't verify the person; `reason` is the method's. */
export const notVerified = (reason: string) =>
  new AppError(
    { code: 'consent_not_verified', status: 400, messageKey: 'consent.errors.notVerified' },
    { reason },
  );

/**
 * A profile lacks a required consent (`consentMissing`): it can't use a device, start a live
 * session or have files uploaded about it (`refuseUnconsented`).
 */
export const profileConsentRequired = (profileId: string, kinds: readonly string[]) =>
  new AppError(
    { code: 'consent_required', status: 403, messageKey: 'consent.errors.profileRequired' },
    { profileId, kinds: [...kinds] },
  );

/** A product route needs a consent that isn't in force (`requireConsent`). */
export const consentRequired = (kind: string) =>
  new AppError(
    { code: 'consent_required', status: 403, messageKey: 'consent.errors.required' },
    { kind },
  );
