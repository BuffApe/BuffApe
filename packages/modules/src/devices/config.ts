import { featureConfig } from '../shared/feature-config.ts';

/** What a product sets about devices in profile mode: `buffcoreModules(product, { devices })`. */
export interface DevicesConfig {
  /** Pairing codes: how many digits, and for how many minutes one works. */
  pairing: { digits: number; minutes: number };
  /** The profile gate's PIN: its digits, the wrong tries before it locks, and the wait after. */
  gate: { digits: number; tries: number; waitSeconds: number };
  /** How recent a sign-in must be to set or change the PIN. Default 10. */
  freshSignInMinutes?: number;
}

const config = featureConfig<DevicesConfig>('devices');
export const setDevicesConfig = config.set;
/** The product's devices configuration; throws when the `devices` feature is off. */
export const devicesConfig = config.get;
