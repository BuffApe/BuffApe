import type { App, ModuleManifest } from '@buffcore/server';
import type { z } from 'zod';

/** What a product sets about managed profiles (a tutoring app: `L-` IDs and its learner settings). */
export interface ProfilesConfig {
  /** The prefix operators read out, e.g. 'L' for L-7KQ2MD. */
  displayPrefix: string;
  /**
   * The product's Zod schema for the profile's `settings` field. A profile starts with `{}`, so
   * give every field a default or make it optional.
   */
  settings: z.ZodType<Record<string, unknown>>;
  /** The product's sensitive kind for the whole settings value; omitted means unmarked. */
  settingsKind?: string;
}

const configured = new WeakMap<ModuleManifest, ProfilesConfig>();

export function setProfilesConfig(manifest: ModuleManifest, config: ProfilesConfig): void {
  configured.set(manifest, config);
}

export function profilesConfig(app: App): ProfilesConfig {
  const manifest = app.modules.find((m) => m.key === 'profiles');
  const config = manifest && configured.get(manifest);
  if (!config) throw new Error('The profiles feature is not turned on');
  return config;
}
