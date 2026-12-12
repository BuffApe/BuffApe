// Turkish (`tr`): the studio's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.tr.json` files beside
// `english.ts` (and the workbench's `workbench/i18n/tr.json`, and the approval words as
// `approval.tr.json` beside `english.ts`, the keys of contracts' `workbench-approval.en.ts`):
// import each file it writes below and spread it into the list. Until a file is listed, its area
// reads in English, key by key. BuffCore's own fill `packages/i18n/src/locales/tr.json`.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/tr.json' with { type: 'json' };
import activity from '../activity.tr.json' with { type: 'json' };
import approval from '../approval.tr.json' with { type: 'json' };
import comp from '../comp.tr.ts';
import content from '../content.tr.json' with { type: 'json' };
import drawn from '../drawn.tr.json' with { type: 'json' };
import files from '../files.tr.json' with { type: 'json' };
import frame from '../frame.tr.json' with { type: 'json' };
import fresh from '../fresh.tr.json' with { type: 'json' };
import later from '../later.tr.json' with { type: 'json' };
import levels from '../levels.tr.json' with { type: 'json' };
import loop from '../loop.tr.json' with { type: 'json' };
import marks from '../marks.tr.json' with { type: 'json' };
import one from '../one.tr.json' with { type: 'json' };
import prototype from '../prototype.tr.json' with { type: 'json' };
import release from '../release.tr.json' with { type: 'json' };
import save from '../save.tr.json' with { type: 'json' };
import simple from '../simple.tr.json' with { type: 'json' };
import snapshot from '../snapshot.tr.json' with { type: 'json' };
import start from '../start.tr.json' with { type: 'json' };
import structure from '../structure.tr.ts';
import work from '../work.tr.json' with { type: 'json' };
import workspace from '../workspace.tr.json' with { type: 'json' };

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
