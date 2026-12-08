// Chinese (Simplified) (`zh`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.zh.json`, and `../locales/zh.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.zh.json' with { type: 'json' };
import automation from '../locales/automation.zh.json' with { type: 'json' };
import consent from '../locales/consent.zh.json' with { type: 'json' };
import devices from '../locales/devices.zh.json' with { type: 'json' };
import errors from '../locales/errors.zh.json' with { type: 'json' };
import identity from '../locales/identity.zh.json' with { type: 'json' };
import inbox from '../locales/inbox.zh.json' with { type: 'json' };
import password from '../locales/password.zh.json' with { type: 'json' };
import privacy from '../locales/privacy.zh.json' with { type: 'json' };
import strings from '../locales/zh.json' with { type: 'json' };

const chinese: Messages = {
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
export default chinese;
