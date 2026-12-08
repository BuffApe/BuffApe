// French (`fr`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.fr.json`, and `../locales/fr.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.fr.json' with { type: 'json' };
import automation from '../locales/automation.fr.json' with { type: 'json' };
import consent from '../locales/consent.fr.json' with { type: 'json' };
import devices from '../locales/devices.fr.json' with { type: 'json' };
import errors from '../locales/errors.fr.json' with { type: 'json' };
import strings from '../locales/fr.json' with { type: 'json' };
import identity from '../locales/identity.fr.json' with { type: 'json' };
import inbox from '../locales/inbox.fr.json' with { type: 'json' };
import password from '../locales/password.fr.json' with { type: 'json' };
import privacy from '../locales/privacy.fr.json' with { type: 'json' };

const french: Messages = {
  ...strings,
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
export default french;
