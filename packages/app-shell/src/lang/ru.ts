// Russian (`ru`): the app shell's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`locales/<area>.ru.json`, and `locales/ru.json` for `strings.en.ts`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import account from '../locales/account.ru.json' with { type: 'json' };
import devices from '../locales/devices.ru.json' with { type: 'json' };
import door from '../locales/door.ru.json' with { type: 'json' };
import notices from '../locales/notices.ru.json' with { type: 'json' };
import password from '../locales/password.ru.json' with { type: 'json' };
import prototype from '../locales/prototype.ru.json' with { type: 'json' };
import reports from '../locales/reports.ru.json' with { type: 'json' };
import strings from '../locales/ru.json' with { type: 'json' };
import showcase from '../locales/showcase.ru.json' with { type: 'json' };
import signup from '../locales/signup.ru.json' with { type: 'json' };

const russian: Messages = {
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
export default russian;
