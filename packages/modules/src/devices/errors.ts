import { AppError } from '@buffcore/server';

/** The devices module's refusals. Each message key is in `locales/`. */

/** The grant is unknown: the device was removed (or never set up). The app goes back to welcome. */
export const deviceUnknown = new AppError({
  code: 'device_unknown',
  status: 401,
  messageKey: 'devices.errors.deviceUnknown',
});

/** The profile asked for isn't one this device may act as now. */
export const profileNotOnDevice = new AppError({
  code: 'profile_not_on_device',
  status: 403,
  messageKey: 'devices.errors.profileNotOnDevice',
});

export const pairingCodeInvalid = new AppError({
  code: 'pairing_code_invalid',
  status: 400,
  messageKey: 'devices.errors.pairingCodeInvalid',
});

/** The account has no PIN yet: profile mode needs one first (`PUT /v1/accounts/:accountId/pin`). */
export const pinRequired = new AppError({
  code: 'pin_required',
  status: 409,
  messageKey: 'devices.errors.pinRequired',
});

/** A new PIN that isn't the product's number of digits. */
export const pinInvalid = (digits: number) =>
  new AppError(
    { code: 'pin_invalid', status: 400, messageKey: 'devices.errors.pinInvalid' },
    { digits },
  );

/** A wrong PIN at the gate, and the tries left before it locks. */
export const pinWrong = (triesLeft: number) =>
  new AppError(
    { code: 'pin_wrong', status: 403, messageKey: 'devices.errors.pinWrong' },
    { triesLeft },
  );

/** Too many wrong PINs: the gate stays shut on every device of the account for `seconds`. */
export const gateLocked = (seconds: number) =>
  new AppError(
    { code: 'gate_locked', status: 429, messageKey: 'devices.errors.gateLocked' },
    { seconds },
  );
