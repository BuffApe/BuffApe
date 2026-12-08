// Japanese (`ja`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.ja.json`, and `../locales/ja.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.ja.json' with { type: 'json' };
import automation from '../locales/automation.ja.json' with { type: 'json' };
import consent from '../locales/consent.ja.json' with { type: 'json' };
import devices from '../locales/devices.ja.json' with { type: 'json' };
import errors from '../locales/errors.ja.json' with { type: 'json' };
import identity from '../locales/identity.ja.json' with { type: 'json' };
import inbox from '../locales/inbox.ja.json' with { type: 'json' };
import shared from '../locales/ja.json' with { type: 'json' };
import password from '../locales/password.ja.json' with { type: 'json' };
import privacy from '../locales/privacy.ja.json' with { type: 'json' };

const japanese: Messages = {
  ...shared,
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
export default japanese;
