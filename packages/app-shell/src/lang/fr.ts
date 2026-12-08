// French (`fr`): the app shell's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`locales/<area>.fr.json`, and `locales/fr.json` for `strings.en.ts`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import account from '../locales/account.fr.json' with { type: 'json' };
import devices from '../locales/devices.fr.json' with { type: 'json' };
import door from '../locales/door.fr.json' with { type: 'json' };
import strings from '../locales/fr.json' with { type: 'json' };
import notices from '../locales/notices.fr.json' with { type: 'json' };
import password from '../locales/password.fr.json' with { type: 'json' };
import prototype from '../locales/prototype.fr.json' with { type: 'json' };
import reports from '../locales/reports.fr.json' with { type: 'json' };
import showcase from '../locales/showcase.fr.json' with { type: 'json' };
import signup from '../locales/signup.fr.json' with { type: 'json' };

const french: Messages = {
  ...strings,
  ...account,
  ...devices,
  ...door,
  ...notices,
  ...password,
  ...reports,
  ...showcase,
  ...signup,
  ...prototype,
};
export default french;
