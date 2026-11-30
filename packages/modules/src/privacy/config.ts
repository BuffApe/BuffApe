import type { App, ModuleManifest, RetentionDays } from '@buffcore/server';

/** What a product sets about privacy: `buffcoreModules(product, { privacy })`. All optional. */
export interface PrivacyConfig {
  /** Days a deletion waits, so it can be cancelled. Default 7; a fraction for shorter tests. */
  holdDays?: number;
  /** Days each kind of data is kept, over BuffCore's defaults. */
  retention?: Partial<RetentionDays>;
}

/** BuffCore's finite defaults: a product that sets nothing keeps less, not more. */
export const RETENTION_DEFAULTS: RetentionDays = {
  sessionLog: 90,
  aiPayloads: 30,
  notifications: 90,
  /** How long an export's ZIP stays to download. */
  exports: 7,
  /** 25 months. */
  events: 761,
  /** 7 years. */
  audit: 2557,
};

export interface PrivacySettings {
  holdDays: number;
  retention: RetentionDays;
}

const settings = new WeakMap<ModuleManifest, PrivacySettings>();

export function setPrivacyConfig(manifest: ModuleManifest, config: PrivacyConfig = {}): void {
  settings.set(manifest, {
    holdDays: config.holdDays ?? 7,
    retention: { ...RETENTION_DEFAULTS, ...config.retention } as RetentionDays,
  });
}

/** The hold and retention days in force: the product's, over BuffCore's defaults. */
export function privacySettings(app: App): PrivacySettings {
  const manifest = app.modules.find((m) => m.key === 'privacy');
  const found = manifest && settings.get(manifest);
  if (!found) throw new Error('The privacy module is not in the composition');
  return found;
}
