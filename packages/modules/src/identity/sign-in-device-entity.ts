import { defineEntity, markSensitive, p, primaryId } from '@buffcore/db';

/**
 * A member's known device (`signIn.newDevice: 'confirm'`, `new-device.ts`): a hash of the random ID
 * the server made for it, never the ID, and only what "Your sign-in" shows: its browser and
 * system, and when it was first and last seen. One row per member and device.
 */
export const SignInDevice = defineEntity({
  name: 'SignInDevice',
  tableName: 'sign_in_devices',
  uniques: [{ properties: ['userId', 'idHash'] }],
  properties: {
    id: primaryId(),
    userId: p.uuid().index(),
    idHash: p.text().index(),
    browser: p.text().nullable(),
    system: p.text().nullable(),
    firstSeenAt: p.datetime(),
    lastSeenAt: p.datetime(),
  },
});
markSensitive('SignInDevice', { idHash: 'secret' });
