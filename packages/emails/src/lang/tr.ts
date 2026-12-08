// Turkish (`tr`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.tr.json`, and `../locales/tr.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.tr.json' with { type: 'json' };
import automation from '../locales/automation.tr.json' with { type: 'json' };
import consent from '../locales/consent.tr.json' with { type: 'json' };
import devices from '../locales/devices.tr.json' with { type: 'json' };
import errors from '../locales/errors.tr.json' with { type: 'json' };
import identity from '../locales/identity.tr.json' with { type: 'json' };
import inbox from '../locales/inbox.tr.json' with { type: 'json' };
import password from '../locales/password.tr.json' with { type: 'json' };
import privacy from '../locales/privacy.tr.json' with { type: 'json' };
import core from '../locales/tr.json' with { type: 'json' };

const turkish: Messages = {
  ...core,
  ...alerts,
  ...automation,
  ...consent,
  ...devices,
  ...errors,
  ...identity,
  ...inbox,
  ...password,
  ...privacy,
};
export default turkish;
