// French (`fr`): the console's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.fr.json` files beside
// `english.ts`: import each file it writes below and spread it into the list. Until a file is
// listed, its area reads in English, key by key. Nothing else names these files. The studio's
// strings load from `workbench/studio/i18n/lang/fr.ts`, BuffCore's own fill `packages/i18n/src/locales/fr.json`.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.fr.json' with { type: 'json' };
import alerts from '../alerts.fr.json' with { type: 'json' };
import analytics from '../analytics.fr.json' with { type: 'json' };
import approvals from '../approvals.fr.json' with { type: 'json' };
import assistant from '../assistant.fr.json' with { type: 'json' };
import automation from '../automation.fr.json' with { type: 'json' };
import connect from '../connect.fr.json' with { type: 'json' };
import consent from '../consent.fr.json' with { type: 'json' };
import content from '../content.fr.json' with { type: 'json' };
import devices from '../devices.fr.json' with { type: 'json' };
import fr from '../fr.json' with { type: 'json' };
import generation from '../generation.fr.json' with { type: 'json' };
import inbox from '../inbox.fr.json' with { type: 'json' };
import jobs from '../jobs.fr.json' with { type: 'json' };
import messages from '../messages.fr.json' with { type: 'json' };
import ops from '../ops.fr.json' with { type: 'json' };
import overview from '../overview.fr.json' with { type: 'json' };
import passkeys from '../passkeys.fr.json' with { type: 'json' };
import people from '../people.fr.json' with { type: 'json' };
import preview from '../preview.fr.json' with { type: 'json' };
import privacy from '../privacy.fr.json' with { type: 'json' };
import realtime from '../realtime.fr.json' with { type: 'json' };
import rights from '../rights.fr.json' with { type: 'json' };
import rules from '../rules.fr.json' with { type: 'json' };
import services from '../services.fr.json' with { type: 'json' };
import showcase from '../showcase.fr.json' with { type: 'json' };

const french: Messages = {
  ...fr,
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
export default french;
