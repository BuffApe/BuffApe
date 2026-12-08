// Portuguese, Brazilian (`pt-BR`): the console's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.pt.json` files beside
// `english.ts`: import each file it writes below and spread it into the list. Until a file is
// listed, its area reads in English, key by key. Nothing else names these files. The studio's
// strings load from `workbench/studio/i18n/lang/pt.ts`, BuffCore's own fill `packages/i18n/src/locales/pt.json`.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.pt.json' with { type: 'json' };
import alerts from '../alerts.pt.json' with { type: 'json' };
import analytics from '../analytics.pt.json' with { type: 'json' };
import approvals from '../approvals.pt.json' with { type: 'json' };
import assistant from '../assistant.pt.json' with { type: 'json' };
import automation from '../automation.pt.json' with { type: 'json' };
import connect from '../connect.pt.json' with { type: 'json' };
import consent from '../consent.pt.json' with { type: 'json' };
import content from '../content.pt.json' with { type: 'json' };
import devices from '../devices.pt.json' with { type: 'json' };
import generation from '../generation.pt.json' with { type: 'json' };
import inbox from '../inbox.pt.json' with { type: 'json' };
import jobs from '../jobs.pt.json' with { type: 'json' };
import messages from '../messages.pt.json' with { type: 'json' };
import ops from '../ops.pt.json' with { type: 'json' };
import overview from '../overview.pt.json' with { type: 'json' };
import passkeys from '../passkeys.pt.json' with { type: 'json' };
import people from '../people.pt.json' with { type: 'json' };
import preview from '../preview.pt.json' with { type: 'json' };
import privacy from '../privacy.pt.json' with { type: 'json' };
import pt from '../pt.json' with { type: 'json' };
import realtime from '../realtime.pt.json' with { type: 'json' };
import rights from '../rights.pt.json' with { type: 'json' };
import rules from '../rules.pt.json' with { type: 'json' };
import services from '../services.pt.json' with { type: 'json' };
import showcase from '../showcase.pt.json' with { type: 'json' };

const portuguese: Messages = {
  ...pt,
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
export default portuguese;
