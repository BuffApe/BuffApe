import type { T } from '@buffcore/i18n';
import type { PinPadLabels } from '@buffcore/ui';
import { useMemo } from 'react';

/** The PinPad's words, the same on the gate and when setting a PIN. */
export const pinLabels = (t: T): PinPadLabels => ({
  entered: (count, length) => t('shell.devices.pin.entered', { count, length }),
  delete: t('shell.devices.pin.delete'),
});

/**
 * When a lock the server reported (`gate_locked` with its `seconds`) ends, in epoch milliseconds:
 * fixed when the seconds arrive, so the PinPad counts down from there.
 */
export function useLockedUntil(seconds: number | undefined): number | undefined {
  return useMemo(
    () => (seconds === undefined ? undefined : Date.now() + seconds * 1000),
    [seconds],
  );
}
