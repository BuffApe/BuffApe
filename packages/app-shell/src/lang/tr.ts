// Turkish (`tr`): the app shell's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`locales/<area>.tr.json`, and `locales/tr.json` for `strings.en.ts`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import account from '../locales/account.tr.json' with { type: 'json' };
import devices from '../locales/devices.tr.json' with { type: 'json' };
import door from '../locales/door.tr.json' with { type: 'json' };
import notices from '../locales/notices.tr.json' with { type: 'json' };
import password from '../locales/password.tr.json' with { type: 'json' };
import prototype from '../locales/prototype.tr.json' with { type: 'json' };
import reports from '../locales/reports.tr.json' with { type: 'json' };
import showcase from '../locales/showcase.tr.json' with { type: 'json' };
import signup from '../locales/signup.tr.json' with { type: 'json' };
import strings from '../locales/tr.json' with { type: 'json' };

const turkish: Messages = {
  ...strings,
  ...account,
  ...devices,
  ...door,
  ...notices,
  ...password,
  ...prototype,
  ...reports,
  ...showcase,
  ...signup,
};
export default turkish;
