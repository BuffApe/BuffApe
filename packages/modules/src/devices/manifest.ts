import { pinChanged } from '@buffcore/emails';
import { defineModule, type ModuleManifest } from '@buffcore/server';
import {
  callerDevice,
  deviceNamesOf,
  deviceRecipient,
  notificationKinds,
} from '../notifications/index.ts';
import { requesterLive } from '../rules/index.ts';
import { authenticateDevice, deviceIsLive } from './auth.ts';
import { deviceKinds } from './claims.ts';
import { type DevicesConfig, setDevicesConfig } from './config.ts';
import { Device, ProfileGate } from './entities.ts';
import { PIN_CHANGED } from './gate.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { deviceNames } from './lookups.ts';
import migrations from './migrations/index.ts';
import { pairingLimit } from './pairing.ts';
import { devicesPrivacy } from './privacy.ts';
import { callerDeviceOf, deviceRecipient as recipient } from './recipients.ts';
import { routes } from './routes.ts';

/**
 * The `devices` feature (IDENTITY_ACCESS.md): a device in profile mode holds a grant to act as
 * the account's profiles, behind a PIN gate. It adds the `device` and `profile` actor kinds.
 */
export function devicesModule(config: DevicesConfig): ModuleManifest {
  const manifest = defineModule({
    key: 'devices',
    description:
      "Devices in profile mode: a member turns a device into profile mode or pairs one with a code; the device holds a grant to act as the account's profiles, picks one, and a PIN gate guards the way back to the member. Members list, rename and revoke devices. It adds the device and profile actor kinds.",
    requires: { modules: ['profiles'] },
    entities: [Device, ProfileGate],
    migrations,
    routes,
    plugin: pairingLimit,
    hooks: { 'server.authenticate': authenticateDevice },
    contributes: [
      deviceKinds,
      notificationKinds.add({
        [PIN_CHANGED]: {
          description: "Tells an account's members that its profile gate PIN changed.",
          label: 'devices.notifications.pinChanged',
          to: ['member'],
          channels: ['email'],
          // A safety notice: nobody turns it off.
          optional: false,
          email: pinChanged,
        },
      }),
      ...devicesPrivacy,
      // Who a device recipient is, the device a caller acts from, and devices' names in the
      // delivery log; and whether a device or profile that asked for a held call is still there.
      deviceRecipient.add(recipient),
      callerDevice.add(callerDeviceOf),
      deviceNamesOf.add(deviceNames),
      requesterLive.add(deviceIsLive),
    ],
    catalog: { en, es },
  });
  setDevicesConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default devicesModule({
  pairing: { digits: 6, minutes: 10 },
  gate: { digits: 4, tries: 3, waitSeconds: 30 },
});
