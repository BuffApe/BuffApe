import { defineModule, type ModuleManifest } from '@buffcore/server';
import { checkUploadsConfig, setUploadsConfig, type UploadsConfig } from './config.ts';
import { Upload } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { checkKindNeeds } from './needs.ts';
import { privacyHooks } from './privacy.ts';
import { PROCESS_JOB, processUpload } from './process.ts';
import { fileRoute, routes } from './read.ts';
import { REMOVE_FILES_JOB, removeUploadFiles } from './remove.ts';
import { uploadRoutes } from './upload.ts';

/**
 * The `uploads` feature (PRIVACY_SECURITY.md): a member or a device acting as a profile uploads a
 * file of a kind the product declares; a job runs the product's processor once and deletes the
 * original; the processed file stays private, read through the API, until the kind's days end.
 */
export function uploadsModule(config: UploadsConfig): ModuleManifest {
  checkUploadsConfig(config);
  const manifest = defineModule({
    key: 'uploads',
    description:
      "Uploads: a member or a device acting as a profile uploads a file of a kind the product declares (types and a size cap); a job runs the product's processor once, deletes the original and keeps the processed file privately for the kind's days, readable by the account's members and the profile it is about.",
    entities: [Upload],
    migrations,
    routes,
    jobs: [
      { name: PROCESS_JOB, run: processUpload },
      { name: REMOVE_FILES_JOB, run: removeUploadFiles },
    ],
    contributes: privacyHooks,
    catalog: { en, es },
    plugin: async (fastify, app) => {
      checkKindNeeds(app);
      await uploadRoutes(fastify, app);
      await fileRoute(fastify);
    },
  });
  setUploadsConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default uploadsModule({ kinds: {} });
