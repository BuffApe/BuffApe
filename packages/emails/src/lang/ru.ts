// Russian (`ru`): the core emails' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../locales/<area>.ru.json`, and `../locales/ru.json` for `locales/en.ts`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import alerts from '../locales/alerts.ru.json' with { type: 'json' };
import automation from '../locales/automation.ru.json' with { type: 'json' };
import consent from '../locales/consent.ru.json' with { type: 'json' };
import devices from '../locales/devices.ru.json' with { type: 'json' };
import errors from '../locales/errors.ru.json' with { type: 'json' };
import identity from '../locales/identity.ru.json' with { type: 'json' };
import inbox from '../locales/inbox.ru.json' with { type: 'json' };
import password from '../locales/password.ru.json' with { type: 'json' };
import privacy from '../locales/privacy.ru.json' with { type: 'json' };
import core from '../locales/ru.json' with { type: 'json' };

const russian: Messages = {
  ...core,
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
export default russian;
