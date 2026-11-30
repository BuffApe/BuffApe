import type { DevicesConfig } from '@buffcore/modules/devices';

/**
 * Shared devices: 6-digit pairing codes that work for 10 minutes, and a 4-digit PIN gate that
 * locks for 30 seconds after 3 wrong tries. The app reads the same digits (`app/src/shell.ts`).
 */
export const devices: DevicesConfig = {
  pairing: { digits: 6, minutes: 10 },
  gate: { digits: 4, tries: 3, waitSeconds: 30 },
};
