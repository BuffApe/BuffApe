// Portuguese (Brazilian) (`pt`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.pt.json`, and `../locales/pt.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.pt.json' with { type: 'json' };
import automation from '../locales/automation.pt.json' with { type: 'json' };
import consent from '../locales/consent.pt.json' with { type: 'json' };
import devices from '../locales/devices.pt.json' with { type: 'json' };
import errors from '../locales/errors.pt.json' with { type: 'json' };
import identity from '../locales/identity.pt.json' with { type: 'json' };
import inbox from '../locales/inbox.pt.json' with { type: 'json' };
import password from '../locales/password.pt.json' with { type: 'json' };
import privacy from '../locales/privacy.pt.json' with { type: 'json' };
import strings from '../locales/pt.json' with { type: 'json' };

const portuguese: Messages = {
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
export default portuguese;
