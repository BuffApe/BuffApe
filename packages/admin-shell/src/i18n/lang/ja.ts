// Japanese (`ja`): the console's strings, loaded only when someone reads the console in Japanese
// (`lang/index.ts`). This language's own files are listed here; nothing else names them. The studio's
// strings load from `workbench/studio/i18n/lang/ja.ts`, BuffCore's own fill `packages/i18n/src/locales/ja.json`.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.ja.json' with { type: 'json' };
import alerts from '../alerts.ja.json' with { type: 'json' };
import analytics from '../analytics.ja.json' with { type: 'json' };
import approvals from '../approvals.ja.json' with { type: 'json' };
import assistant from '../assistant.ja.json' with { type: 'json' };
import automation from '../automation.ja.json' with { type: 'json' };
import connect from '../connect.ja.json' with { type: 'json' };
import consent from '../consent.ja.json' with { type: 'json' };
import content from '../content.ja.json' with { type: 'json' };
import devices from '../devices.ja.json' with { type: 'json' };
import generation from '../generation.ja.json' with { type: 'json' };
import inbox from '../inbox.ja.json' with { type: 'json' };
import ja from '../ja.json' with { type: 'json' };
import jobs from '../jobs.ja.json' with { type: 'json' };
import messages from '../messages.ja.json' with { type: 'json' };
import ops from '../ops.ja.json' with { type: 'json' };
import overview from '../overview.ja.json' with { type: 'json' };
import passkeys from '../passkeys.ja.json' with { type: 'json' };
import people from '../people.ja.json' with { type: 'json' };
import preview from '../preview.ja.json' with { type: 'json' };
import privacy from '../privacy.ja.json' with { type: 'json' };
import realtime from '../realtime.ja.json' with { type: 'json' };
import rights from '../rights.ja.json' with { type: 'json' };
import rules from '../rules.ja.json' with { type: 'json' };
import services from '../services.ja.json' with { type: 'json' };
import showcase from '../showcase.ja.json' with { type: 'json' };

const japanese: Messages = {
  ...ja,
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
export default japanese;
