import { featureConfig } from '../shared/feature-config.ts';
import { type PushProvider, pushProviders } from './providers/index.ts';

/** The push feature's providers: BuffCore's own by default; a product may pass others. */
export interface PushConfig {
  providers: readonly PushProvider[];
}

export const DEFAULT_PUSH_CONFIG: PushConfig = { providers: pushProviders };

const config = featureConfig<PushConfig>('push');
export const setPushConfig = config.set;
/** The push feature's configuration; throws when `push` is off. */
export const pushConfig = config.get;
