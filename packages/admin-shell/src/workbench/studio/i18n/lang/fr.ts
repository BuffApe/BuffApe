// French (`fr`): the studio's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.fr.json` files beside
// `english.ts` (and the workbench's `workbench/i18n/fr.json`, and the approval words as
// `approval.fr.json` beside `english.ts`, the keys of contracts' `workbench-approval.en.ts`):
// import each file it writes below and spread it into the list. Until a file is listed, its area
// reads in English, key by key. BuffCore's own fill `packages/i18n/src/locales/fr.json`.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/fr.json' with { type: 'json' };
import activity from '../activity.fr.json' with { type: 'json' };
import approval from '../approval.fr.json' with { type: 'json' };
import comp from '../comp.fr.ts';
import content from '../content.fr.json' with { type: 'json' };
import drawn from '../drawn.fr.json' with { type: 'json' };
import files from '../files.fr.json' with { type: 'json' };
import frame from '../frame.fr.json' with { type: 'json' };
import fresh from '../fresh.fr.json' with { type: 'json' };
import later from '../later.fr.json' with { type: 'json' };
import levels from '../levels.fr.json' with { type: 'json' };
import loop from '../loop.fr.json' with { type: 'json' };
import marks from '../marks.fr.json' with { type: 'json' };
import one from '../one.fr.json' with { type: 'json' };
import prototype from '../prototype.fr.json' with { type: 'json' };
import release from '../release.fr.json' with { type: 'json' };
import save from '../save.fr.json' with { type: 'json' };
import simple from '../simple.fr.json' with { type: 'json' };
import snapshot from '../snapshot.fr.json' with { type: 'json' };
import start from '../start.fr.json' with { type: 'json' };
import structure from '../structure.fr.ts';
import work from '../work.fr.json' with { type: 'json' };
import workspace from '../workspace.fr.json' with { type: 'json' };

const messages: Messages = {
  ...workbench,
  ...approval,
  ...structure,
  ...comp,
  ...content,
  ...prototype,
  ...simple,
  ...release,
  ...save,
  ...drawn,
  ...files,
  ...frame,
  ...activity,
  ...fresh,
  ...levels,
  ...loop,
  ...marks,
  ...one,
  ...start,
  ...later,
  ...snapshot,
  ...work,
  ...workspace,
};
export default messages;
