export { type DiscoveryChannel, describe, discoveryChannels, reachable } from './discovery.ts';
export { createIntakeKey, type IntakeKey, listIntakeKeys, revokeIntakeKey } from './intake-keys.ts';
export { gatewayKeyOf } from './key-auth.ts';
export {
  createMachineKey,
  listMachineKeys,
  MACHINE_KEY_HEADER,
  MACHINE_KEY_PREFIX,
  type MachineKey,
  machineOf,
  requireMachinePart,
  revokeMachineKey,
  revokeMachineKeys,
} from './machine-keys.ts';
export { type ConnectOptions, connectModule, default } from './manifest.ts';
export { mcpOAuth, mcpResource } from './oauth.ts';
export { mcpChallenge, resourceMetadataUrl } from './oauth-door.ts';
export {
  listOrphanIntakeKeys,
  type OrphanIntakeKeys,
  revokeOrphanIntakeKeys,
} from './orphan-intake-keys.ts';
export { revokeExtensionIntakeKeys } from './remove-intake-keys.ts';
export { sendWebhook } from './send-webhook.ts';
