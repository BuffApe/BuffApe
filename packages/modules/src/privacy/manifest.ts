import { defineModule, type ModuleManifest } from '@buffcore/server';
import { type PrivacyConfig, setPrivacyConfig } from './config.ts';
import { runDeletion } from './deletion.ts';
import { downloadRoutes } from './download.ts';
import { PrivacyRequest } from './entities.ts';
import { runExport } from './export.ts';
import { ownHooks } from './hooks.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import { tellAsked } from './mail.ts';
import migrations from './migrations/index.ts';
import { ASKED_JOB, DELETE_JOB, EXPORT_JOB } from './requests.ts';
import { dailyJob } from './retention.ts';
import { routes } from './routes.ts';

/** Privacy (core, PRIVACY_SECURITY.md): exports, deletions with a hold, and retention. */
export function privacyModule(config: PrivacyConfig = {}): ModuleManifest {
  const manifest = defineModule({
    key: 'privacy',
    description:
      "Privacy: a member or the Owner exports an account (a ZIP of every module's part, downloaded signed in) or deletes a profile or an account after a hold, in one transaction across modules, keeping events and cost rows under an anonymous ID; a daily job deletes what is past its retention.",
    entities: [PrivacyRequest],
    migrations,
    routes,
    jobs: [
      { name: EXPORT_JOB, run: runExport },
      { name: DELETE_JOB, run: runDeletion },
      { name: ASKED_JOB, run: tellAsked },
      dailyJob,
    ],
    contributes: ownHooks,
    catalog: { en, es },
    plugin: downloadRoutes,
  });
  setPrivacyConfig(manifest, config);
  return manifest;
}

export default privacyModule();
