// Japanese (`ja`): the studio's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.ja.json` files beside
// `english.ts` (and the workbench's `workbench/i18n/ja.json`, and the approval words as
// `approval.ja.json` beside `english.ts`, the keys of contracts' `workbench-approval.en.ts`):
// import each file it writes below and spread it into the list. Until a file is listed, its area
// reads in English, key by key. BuffCore's own fill `packages/i18n/src/locales/ja.json`.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/ja.json' with { type: 'json' };
import activity from '../activity.ja.json' with { type: 'json' };
import approval from '../approval.ja.json' with { type: 'json' };
import comp from '../comp.ja.ts';
import content from '../content.ja.json' with { type: 'json' };
import drawn from '../drawn.ja.json' with { type: 'json' };
import files from '../files.ja.json' with { type: 'json' };
import frame from '../frame.ja.json' with { type: 'json' };
import fresh from '../fresh.ja.json' with { type: 'json' };
import later from '../later.ja.json' with { type: 'json' };
import levels from '../levels.ja.json' with { type: 'json' };
import loop from '../loop.ja.json' with { type: 'json' };
import marks from '../marks.ja.json' with { type: 'json' };
import one from '../one.ja.json' with { type: 'json' };
import prototype from '../prototype.ja.json' with { type: 'json' };
import release from '../release.ja.json' with { type: 'json' };
import save from '../save.ja.json' with { type: 'json' };
import simple from '../simple.ja.json' with { type: 'json' };
import snapshot from '../snapshot.ja.json' with { type: 'json' };
import start from '../start.ja.json' with { type: 'json' };
import structure from '../structure.ja.ts';
import work from '../work.ja.json' with { type: 'json' };
import workspace from '../workspace.ja.json' with { type: 'json' };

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
