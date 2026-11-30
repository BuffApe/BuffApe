import {
  adminListDevices,
  adminRemoveDevice,
  createDevice,
  createPairingCode,
  getDevice,
  getPin,
  leaveDevice,
  listDevices,
  openGate,
  pairDevice,
  removeDevice,
  setPin,
  updateDevice,
} from '@buffcore/contracts/devices';
import { handle } from '@buffcore/server';
import * as gate from './gate.ts';
import * as grants from './grants.ts';
import { createPairingCode as makeCode, pair } from './pairing.ts';

export const routes = [
  handle(listDevices, async ({ params }, ctx) => {
    grants.memberOf(ctx, params.accountId);
    return grants.listDevices(ctx, params.accountId);
  }),
  handle(createDevice, ({ params, body }, ctx) =>
    grants.grantThisDevice(ctx, params.accountId, body),
  ),
  handle(createPairingCode, ({ params, body }, ctx) =>
    makeCode(ctx, params.accountId, body.profileIds),
  ),
  handle(pairDevice, ({ body }, ctx) => pair(ctx, body)),
  handle(updateDevice, ({ params, body }, ctx) => grants.updateDevice(ctx, params.deviceId, body)),
  handle(removeDevice, async ({ params }, ctx) => {
    await grants.removeMemberDevice(ctx, params.deviceId);
    return { ok: true };
  }),
  handle(getDevice, (_req, ctx) => grants.thisDevice(ctx)),
  handle(getPin, ({ params }, ctx) => gate.pinState(ctx, params.accountId)),
  handle(setPin, async ({ params, body }, ctx) => {
    await gate.setPin(ctx, params.accountId, body.pin);
    return { ok: true };
  }),
  handle(openGate, async ({ body }, ctx) => {
    await gate.openGate(ctx, body.pin);
    return { ok: true };
  }),
  handle(leaveDevice, async ({ body }, ctx) => {
    await gate.leave(ctx, body.pin);
    return { ok: true };
  }),
  handle(adminListDevices, ({ params }, ctx) => grants.listDevices(ctx, params.accountId)),
  handle(
    adminRemoveDevice,
    async ({ params }, ctx) => {
      await grants.removeDevice(ctx, params.deviceId);
      return { ok: true };
    },
    { describe: grants.describeRemove },
  ),
];
