// Spanish: the console's strings, loaded only when someone reads the console in Spanish
// (`lang/index.ts`). This language's own files are listed here; nothing else names them.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.es.json' with { type: 'json' };
import alerts from '../alerts.es.json' with { type: 'json' };
import analytics from '../analytics.es.json' with { type: 'json' };
import approvals from '../approvals.es.json' with { type: 'json' };
import assistant from '../assistant.es.json' with { type: 'json' };
import automation from '../automation.es.json' with { type: 'json' };
import connect from '../connect.es.json' with { type: 'json' };
import consent from '../consent.es.json' with { type: 'json' };
import content from '../content.es.json' with { type: 'json' };
import devices from '../devices.es.json' with { type: 'json' };
import es from '../es.json' with { type: 'json' };
import generation from '../generation.es.json' with { type: 'json' };
import inbox from '../inbox.es.json' with { type: 'json' };
import jobs from '../jobs.es.json' with { type: 'json' };
import messages from '../messages.es.json' with { type: 'json' };
import ops from '../ops.es.json' with { type: 'json' };
import overview from '../overview.es.json' with { type: 'json' };
import passkeys from '../passkeys.es.json' with { type: 'json' };
import people from '../people.es.json' with { type: 'json' };
import preview from '../preview.es.json' with { type: 'json' };
import privacy from '../privacy.es.json' with { type: 'json' };
import realtime from '../realtime.es.json' with { type: 'json' };
import rights from '../rights.es.json' with { type: 'json' };
import rules from '../rules.es.json' with { type: 'json' };
import services from '../services.es.json' with { type: 'json' };
import showcase from '../showcase.es.json' with { type: 'json' };

const spanish: Messages = {
  ...es,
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
export default spanish;
