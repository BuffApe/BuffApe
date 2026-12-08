// Portuguese (Brazilian) (`pt`): the app shell's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`locales/<area>.pt.json`, and `locales/pt.json` for `strings.en.ts`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import account from '../locales/account.pt.json' with { type: 'json' };
import devices from '../locales/devices.pt.json' with { type: 'json' };
import door from '../locales/door.pt.json' with { type: 'json' };
import notices from '../locales/notices.pt.json' with { type: 'json' };
import password from '../locales/password.pt.json' with { type: 'json' };
import prototype from '../locales/prototype.pt.json' with { type: 'json' };
import strings from '../locales/pt.json' with { type: 'json' };
import reports from '../locales/reports.pt.json' with { type: 'json' };
import showcase from '../locales/showcase.pt.json' with { type: 'json' };
import signup from '../locales/signup.pt.json' with { type: 'json' };

const portuguese: Messages = {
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
export default portuguese;
