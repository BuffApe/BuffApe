import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * A device in profile mode (only those get a row): its account, the profiles its grant may act
 * as, and the grant's secret, stored hashed (SHA-256; the secret itself is shown once). Removing
 * the device deletes the row, so its grant stops working. `createdBy` is the member who set it up.
 */
export const Device = defineEntity({
  name: 'Device',
  tableName: 'devices',
  properties: {
    id: primaryId(),
    accountId: p.uuid().index(),
    name: p.text(),
    profileIds: p.array(),
    secretHash: p.text().unique(),
    createdBy: p.uuid(),
    createdAt: p.datetime().onCreate(() => new Date()),
    lastSeenAt: p.datetime().nullable(),
  },
});
// A member names the device, perhaps after a child ("Ana's tablet").
markSensitive('Device', { name: 'contact' });

/**
 * An account's profile gate: its one PIN, which guards the way from a device in profile mode back
 * to the member (`gate.ts`). Only the PIN's hash is kept; an account without a row has no PIN yet.
 */
export const ProfileGate = defineEntity({
  name: 'ProfileGate',
  tableName: 'profile_gates',
  properties: {
    accountId: p.uuid().primary(),
    pinHash: p.text(),
  },
});
