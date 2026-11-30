import { defineModule } from '@buffcore/server';
import { ErrorEvent, ErrorGroup } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { errorsPrivacy } from './privacy.ts';
import { routes } from './routes.ts';
import { captureError } from './service.ts';

export default defineModule({
  key: 'errors',
  description:
    "BuffCore's own error tracking: errors from the server and the apps, scrubbed, grouped by fingerprint, emailed to the Owner when new or back, and shown in Operations › Errors.",
  requires: { modules: ['identity'] },
  entities: [ErrorGroup, ErrorEvent],
  migrations,
  routes,
  catalog: { en, es },
  hooks: {
    'server.onError': (error, report, app) => captureError(app, error, report),
  },
  contributes: errorsPrivacy,
});
