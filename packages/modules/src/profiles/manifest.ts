import { markSensitive } from '@buffcore/db';
import { defineModule, type ModuleManifest } from '@buffcore/server';
import { z } from 'zod';
import { previewSubject } from '../identity/index.ts';
import { type ProfilesConfig, setProfilesConfig } from './config.ts';
import { Profile } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { profilesPrivacy } from './privacy.ts';
import { profileRoutes } from './routes.ts';
import { minimal } from './seeds.ts';
import { previewProfile } from './service.ts';
import { checkSettingsCarries } from './settings-check.ts';

/** The `profiles` feature, configured by the product: its ID prefix and its settings schema. */
export function profilesModule(config: ProfilesConfig): ModuleManifest {
  if (config.settingsKind) {
    markSensitive('Profile', { settings: config.settingsKind });
    markSensitive('ProfilesSql', { settings: config.settingsKind });
  }
  const manifest = defineModule({
    key: 'profiles',
    description:
      'Managed profiles: people without credentials (a tutoring app: children) who belong to one account, with a name, a language and product settings; operators find them by name or display ID and can make test profiles that have no account (the only profiles a preview may show). The Owner pauses and resumes a profile: while paused no device acts as it and no live session starts for it.',
    entities: [Profile],
    migrations,
    routes: profileRoutes(config.settingsKind),
    seeds: { minimal },
    contributes: [previewSubject.add(previewProfile), ...profilesPrivacy],
    catalog: { en, es },
    // Every composed package's routes: one returning settings at an MCP door declares their kind.
    plugin: async (_server, app) => checkSettingsCarries(app.modules, config.settingsKind),
  });
  setProfilesConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default profilesModule({ displayPrefix: 'P', settings: z.object({}) });
