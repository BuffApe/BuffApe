import type { Messages } from '@buffcore/i18n';
import ai from './ai.en.ts';
import alerts from './alerts.en.ts';
import analytics from './analytics.en.ts';
import approvals from './approvals.en.ts';
import assistant from './assistant.en.ts';
import automation from './automation.en.ts';
import connect from './connect.en.ts';
import consent from './consent.en.ts';
import content from './content.en.ts';
import devices from './devices.en.ts';
import en from './en.ts';
import generation from './generation.en.ts';
import inbox from './inbox.en.ts';
import jobs from './jobs.en.ts';
import messages from './messages.en.ts';
import ops from './ops.en.ts';
import overview from './overview.en.ts';
import passkeys from './passkeys.en.ts';
import people from './people.en.ts';
import preview from './preview.en.ts';
import privacy from './privacy.en.ts';
import realtime from './realtime.en.ts';
import rights from './rights.en.ts';
import rules from './rules.en.ts';
import services from './services.en.ts';
import showcase from './showcase.en.ts';

/**
 * The console's strings in English: its own (`en.ts`) and each area's (`<area>.en.ts`), one file
 * per area so no two slices edit the same file. The console's bundle carries English alone; every
 * other language loads when someone picks it (`lang/`). To add an area: write `<area>.en.ts` and
 * spread it here, then add `<area>.<code>.json` to each language's loader in `lang/`.
 */
export const adminEnglish: Messages = {
  ...en,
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
