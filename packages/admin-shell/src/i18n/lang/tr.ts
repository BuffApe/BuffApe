// Turkish (`tr`): the console's strings, loaded only when someone reads the console in Turkish
// (`lang/index.ts`). This language's own files are listed here; nothing else names them.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.tr.json' with { type: 'json' };
import alerts from '../alerts.tr.json' with { type: 'json' };
import analytics from '../analytics.tr.json' with { type: 'json' };
import approvals from '../approvals.tr.json' with { type: 'json' };
import assistant from '../assistant.tr.json' with { type: 'json' };
import automation from '../automation.tr.json' with { type: 'json' };
import connect from '../connect.tr.json' with { type: 'json' };
import consent from '../consent.tr.json' with { type: 'json' };
import content from '../content.tr.json' with { type: 'json' };
import devices from '../devices.tr.json' with { type: 'json' };
import generation from '../generation.tr.json' with { type: 'json' };
import inbox from '../inbox.tr.json' with { type: 'json' };
import jobs from '../jobs.tr.json' with { type: 'json' };
import messages from '../messages.tr.json' with { type: 'json' };
import ops from '../ops.tr.json' with { type: 'json' };
import overview from '../overview.tr.json' with { type: 'json' };
import passkeys from '../passkeys.tr.json' with { type: 'json' };
import people from '../people.tr.json' with { type: 'json' };
import preview from '../preview.tr.json' with { type: 'json' };
import privacy from '../privacy.tr.json' with { type: 'json' };
import realtime from '../realtime.tr.json' with { type: 'json' };
import rights from '../rights.tr.json' with { type: 'json' };
import rules from '../rules.tr.json' with { type: 'json' };
import services from '../services.tr.json' with { type: 'json' };
import showcase from '../showcase.tr.json' with { type: 'json' };
import tr from '../tr.json' with { type: 'json' };

const turkish: Messages = {
  ...tr,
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
export default turkish;
