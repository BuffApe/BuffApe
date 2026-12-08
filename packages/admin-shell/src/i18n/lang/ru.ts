// Russian (`ru`): the console's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.ru.json` files beside
// `english.ts`: import each file it writes below and spread it into the list. Until a file is
// listed, its area reads in English, key by key. Nothing else names these files. The studio's
// strings load from `workbench/studio/i18n/lang/ru.ts`, BuffCore's own fill `packages/i18n/src/locales/ru.json`.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.ru.json' with { type: 'json' };
import alerts from '../alerts.ru.json' with { type: 'json' };
import analytics from '../analytics.ru.json' with { type: 'json' };
import approvals from '../approvals.ru.json' with { type: 'json' };
import assistant from '../assistant.ru.json' with { type: 'json' };
import automation from '../automation.ru.json' with { type: 'json' };
import connect from '../connect.ru.json' with { type: 'json' };
import consent from '../consent.ru.json' with { type: 'json' };
import content from '../content.ru.json' with { type: 'json' };
import devices from '../devices.ru.json' with { type: 'json' };
import generation from '../generation.ru.json' with { type: 'json' };
import inbox from '../inbox.ru.json' with { type: 'json' };
import jobs from '../jobs.ru.json' with { type: 'json' };
import messages from '../messages.ru.json' with { type: 'json' };
import ops from '../ops.ru.json' with { type: 'json' };
import overview from '../overview.ru.json' with { type: 'json' };
import passkeys from '../passkeys.ru.json' with { type: 'json' };
import people from '../people.ru.json' with { type: 'json' };
import preview from '../preview.ru.json' with { type: 'json' };
import privacy from '../privacy.ru.json' with { type: 'json' };
import realtime from '../realtime.ru.json' with { type: 'json' };
import rights from '../rights.ru.json' with { type: 'json' };
import ru from '../ru.json' with { type: 'json' };
import rules from '../rules.ru.json' with { type: 'json' };
import services from '../services.ru.json' with { type: 'json' };
import showcase from '../showcase.ru.json' with { type: 'json' };

const russian: Messages = {
  ...ru,
  ...ai,
  ...alerts,
  ...analytics,
  ...approvals,
  ...assistant,
  ...automation,
  ...connect,
  ...consent,
  ...content,
  ...devices,
  ...generation,
  ...inbox,
  ...jobs,
  ...messages,
  ...ops,
  ...overview,
  ...passkeys,
  ...people,
  ...preview,
  ...privacy,
  ...realtime,
  ...rights,
  ...rules,
  ...services,
  ...showcase,
};
export default russian;
