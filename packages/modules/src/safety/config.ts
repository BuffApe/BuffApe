import type { FlagSeverity } from '@buffcore/contracts/inbox';
import { featureConfig } from '../shared/feature-config.ts';

/** What a product sets about safety flags: `buffcoreModules(product, { safety })`. All optional. */
export interface SafetyConfig {
  /** Flags at this severity or above page every active Owner. Default `high`. */
  pageAt?: FlagSeverity;
}

export const SAFETY_DEFAULTS: Required<SafetyConfig> = { pageAt: 'high' };

const config = featureConfig<Required<SafetyConfig>>('safety');
export const setSafetyConfig = config.set;
/** The paging severity in force: the product's, over BuffCore's default. */
export const safetyConfig = config.get;
