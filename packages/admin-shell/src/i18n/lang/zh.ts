// Chinese, Simplified (`zh-CN`): the console's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.zh.json` files beside
// `english.ts`: import each file it writes below and spread it into the list. Until a file is
// listed, its area reads in English, key by key. Nothing else names these files. The studio's
// strings load from `workbench/studio/i18n/lang/zh.ts`, BuffCore's own fill `packages/i18n/src/locales/zh.json`.
import type { Messages } from '@buffcore/i18n';
import ai from '../ai.zh.json' with { type: 'json' };
import alerts from '../alerts.zh.json' with { type: 'json' };
import analytics from '../analytics.zh.json' with { type: 'json' };
import approvals from '../approvals.zh.json' with { type: 'json' };
import assistant from '../assistant.zh.json' with { type: 'json' };
import automation from '../automation.zh.json' with { type: 'json' };
import connect from '../connect.zh.json' with { type: 'json' };
import consent from '../consent.zh.json' with { type: 'json' };
import content from '../content.zh.json' with { type: 'json' };
import devices from '../devices.zh.json' with { type: 'json' };
import generation from '../generation.zh.json' with { type: 'json' };
import inbox from '../inbox.zh.json' with { type: 'json' };
import jobs from '../jobs.zh.json' with { type: 'json' };
import messages from '../messages.zh.json' with { type: 'json' };
import ops from '../ops.zh.json' with { type: 'json' };
import overview from '../overview.zh.json' with { type: 'json' };
import passkeys from '../passkeys.zh.json' with { type: 'json' };
import people from '../people.zh.json' with { type: 'json' };
import preview from '../preview.zh.json' with { type: 'json' };
import privacy from '../privacy.zh.json' with { type: 'json' };
import realtime from '../realtime.zh.json' with { type: 'json' };
import rights from '../rights.zh.json' with { type: 'json' };
import rules from '../rules.zh.json' with { type: 'json' };
import services from '../services.zh.json' with { type: 'json' };
import showcase from '../showcase.zh.json' with { type: 'json' };
import zh from '../zh.json' with { type: 'json' };

const chinese: Messages = {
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
  ...zh,
};
export default chinese;
