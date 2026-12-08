// Korean (`ko`): the console's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.ko.json` files beside
// `english.ts`: import each file it writes below and spread it into the list. Until a file is
// listed, its area reads in English, key by key. Nothing else names these files. The studio's
// strings load from `workbench/studio/i18n/lang/ko.ts`, BuffCore's own fill `packages/i18n/src/locales/ko.json`.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.ko.json' with { type: 'json' };
import alerts from '../alerts.ko.json' with { type: 'json' };
import analytics from '../analytics.ko.json' with { type: 'json' };
import approvals from '../approvals.ko.json' with { type: 'json' };
import assistant from '../assistant.ko.json' with { type: 'json' };
import automation from '../automation.ko.json' with { type: 'json' };
import connect from '../connect.ko.json' with { type: 'json' };
import consent from '../consent.ko.json' with { type: 'json' };
import content from '../content.ko.json' with { type: 'json' };
import devices from '../devices.ko.json' with { type: 'json' };
import generation from '../generation.ko.json' with { type: 'json' };
import inbox from '../inbox.ko.json' with { type: 'json' };
import jobs from '../jobs.ko.json' with { type: 'json' };
import ko from '../ko.json' with { type: 'json' };
import messages from '../messages.ko.json' with { type: 'json' };
import ops from '../ops.ko.json' with { type: 'json' };
import overview from '../overview.ko.json' with { type: 'json' };
import passkeys from '../passkeys.ko.json' with { type: 'json' };
import people from '../people.ko.json' with { type: 'json' };
import preview from '../preview.ko.json' with { type: 'json' };
import privacy from '../privacy.ko.json' with { type: 'json' };
import realtime from '../realtime.ko.json' with { type: 'json' };
import rights from '../rights.ko.json' with { type: 'json' };
import rules from '../rules.ko.json' with { type: 'json' };
import services from '../services.ko.json' with { type: 'json' };
import showcase from '../showcase.ko.json' with { type: 'json' };

const korean: Messages = {
  ...ko,
  ...people,
  ...inbox,
  ...preview,
  ...content,
  ...ai,
  ...generation,
  ...ops,
  ...realtime,
  ...devices,
  ...consent,
  ...privacy,
  ...messages,
  ...services,
  ...overview,
  ...automation,
  ...analytics,
  ...connect,
  ...showcase,
  ...rights,
  ...approvals,
  ...assistant,
  ...rules,
  ...jobs,
  ...alerts,
  ...passkeys,
};
export default korean;
