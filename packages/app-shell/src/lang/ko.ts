// Korean (`ko`): the app shell's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`locales/<area>.ko.json`, and `locales/ko.json` for `strings.en.ts`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import account from '../locales/account.ko.json' with { type: 'json' };
import devices from '../locales/devices.ko.json' with { type: 'json' };
import door from '../locales/door.ko.json' with { type: 'json' };
import ko from '../locales/ko.json' with { type: 'json' };
import notices from '../locales/notices.ko.json' with { type: 'json' };
import password from '../locales/password.ko.json' with { type: 'json' };
import prototype from '../locales/prototype.ko.json' with { type: 'json' };
import reports from '../locales/reports.ko.json' with { type: 'json' };
import showcase from '../locales/showcase.ko.json' with { type: 'json' };
import signup from '../locales/signup.ko.json' with { type: 'json' };

const korean: Messages = {
  ...ko,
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
export default korean;
