// Chinese (Simplified) (`zh`): the app shell's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`locales/<area>.zh.json`, and `locales/zh.json` for `strings.en.ts`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import account from '../locales/account.zh.json' with { type: 'json' };
import devices from '../locales/devices.zh.json' with { type: 'json' };
import door from '../locales/door.zh.json' with { type: 'json' };
import notices from '../locales/notices.zh.json' with { type: 'json' };
import password from '../locales/password.zh.json' with { type: 'json' };
import prototype from '../locales/prototype.zh.json' with { type: 'json' };
import reports from '../locales/reports.zh.json' with { type: 'json' };
import showcase from '../locales/showcase.zh.json' with { type: 'json' };
import signup from '../locales/signup.zh.json' with { type: 'json' };
import strings from '../locales/zh.json' with { type: 'json' };

const chinese: Messages = {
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
export default chinese;
