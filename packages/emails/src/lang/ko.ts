// Korean (`ko`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.ko.json`, and `../locales/ko.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.ko.json' with { type: 'json' };
import automation from '../locales/automation.ko.json' with { type: 'json' };
import consent from '../locales/consent.ko.json' with { type: 'json' };
import devices from '../locales/devices.ko.json' with { type: 'json' };
import errors from '../locales/errors.ko.json' with { type: 'json' };
import identity from '../locales/identity.ko.json' with { type: 'json' };
import inbox from '../locales/inbox.ko.json' with { type: 'json' };
import ko from '../locales/ko.json' with { type: 'json' };
import password from '../locales/password.ko.json' with { type: 'json' };
import privacy from '../locales/privacy.ko.json' with { type: 'json' };

const korean: Messages = {
  ...ko,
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
export default korean;
