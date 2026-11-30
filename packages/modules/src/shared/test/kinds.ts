// For a test that acts as a device in profile mode without composing `devices`: the actor kinds
// `devices` adds (the server refuses a kind no package added), its answer to which device a caller
// acts from (read from the claims it gives its actors), and its actors as it makes them.
import { defineModule } from '@buffcore/server';
import { deviceActor, deviceKinds, profileActor } from '../../devices/claims.ts';
import { callerDeviceOf } from '../../devices/recipients.ts';
import { callerDevice } from '../../notifications/index.ts';

/** A module that adds `devices`' actor kinds and reads its claims, and nothing else. */
export const deviceKindsModule = defineModule({
  key: 'test-kinds',
  description: 'Test helper: the device and profile actor kinds, as devices adds them.',
  contributes: [deviceKinds, callerDevice.add(callerDeviceOf)],
});

/** A device of `accountId` before a profile is picked, its grant naming `profileIds`. */
export const deviceOn = (deviceId: string, accountId: string, profileIds: string[] = []) =>
  deviceActor({ deviceId, accountId, profileIds });

/** A profile of `accountId` acting on a device. */
export const profileOn = (
  deviceId: string,
  accountId: string,
  profileId: string,
  locale?: string,
) => profileActor({ deviceId, accountId }, profileId, locale);
