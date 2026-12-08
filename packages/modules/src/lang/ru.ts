// Russian (`ru`): the modules' strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../<module>/locales/ru.json`), and lists each module's file below under its module key (`errors: errorsFr`).
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai/locales/ru.json' with { type: 'json' };
import assistant from '../assistant/locales/ru.json' with { type: 'json' };
import automation from '../automation/locales/ru.json' with { type: 'json' };
import connect from '../connect/locales/ru.json' with { type: 'json' };
import consent from '../consent/locales/ru.json' with { type: 'json' };
import content from '../content/locales/ru.json' with { type: 'json' };
import devices from '../devices/locales/ru.json' with { type: 'json' };
import errors from '../errors/locales/ru.json' with { type: 'json' };
import gateway from '../gateway/locales/ru.json' with { type: 'json' };
import generation from '../generation/locales/ru.json' with { type: 'json' };
import host from '../host/locales/ru.json' with { type: 'json' };
import identity from '../identity/locales/ru.json' with { type: 'json' };
import inbox from '../inbox/locales/ru.json' with { type: 'json' };
import mailboxes from '../mailboxes/locales/ru.json' with { type: 'json' };
import notifications from '../notifications/locales/ru.json' with { type: 'json' };
import ops from '../ops/locales/ru.json' with { type: 'json' };
import privacy from '../privacy/locales/ru.json' with { type: 'json' };
import profiles from '../profiles/locales/ru.json' with { type: 'json' };
import push from '../push/locales/ru.json' with { type: 'json' };
import realtime from '../realtime/locales/ru.json' with { type: 'json' };
import rules from '../rules/locales/ru.json' with { type: 'json' };
import safety from '../safety/locales/ru.json' with { type: 'json' };
import uploads from '../uploads/locales/ru.json' with { type: 'json' };

const russian: Readonly<Record<string, Messages>> = {
  ai,
  assistant,
  automation,
  connect,
  consent,
  content,
  devices,
  errors,
  gateway,
  generation,
  host,
  identity,
  inbox,
  mailboxes,
  notifications,
  ops,
  privacy,
  profiles,
  push,
  realtime,
  rules,
  safety,
  uploads,
};
export default russian;
