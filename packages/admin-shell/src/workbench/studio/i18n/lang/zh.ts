// Chinese, Simplified (`zh-CN`): the studio's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.zh.json` files beside
// `english.ts` (and the workbench's `workbench/i18n/zh.json`, and the approval words as
// `approval.zh.json` beside `english.ts`, the keys of contracts' `workbench-approval.en.ts`):
// import each file it writes below and spread it into the list. Until a file is listed, its area
// reads in English, key by key. BuffCore's own fill `packages/i18n/src/locales/zh.json`.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/zh.json' with { type: 'json' };
import activity from '../activity.zh.json' with { type: 'json' };
import approval from '../approval.zh.json' with { type: 'json' };
import comp from '../comp.zh.ts';
import content from '../content.zh.json' with { type: 'json' };
import drawn from '../drawn.zh.json' with { type: 'json' };
import files from '../files.zh.json' with { type: 'json' };
import frame from '../frame.zh.json' with { type: 'json' };
import fresh from '../fresh.zh.json' with { type: 'json' };
import later from '../later.zh.json' with { type: 'json' };
import levels from '../levels.zh.json' with { type: 'json' };
import loop from '../loop.zh.json' with { type: 'json' };
import marks from '../marks.zh.json' with { type: 'json' };
import one from '../one.zh.json' with { type: 'json' };
import prototype from '../prototype.zh.json' with { type: 'json' };
import release from '../release.zh.json' with { type: 'json' };
import save from '../save.zh.json' with { type: 'json' };
import simple from '../simple.zh.json' with { type: 'json' };
import snapshot from '../snapshot.zh.json' with { type: 'json' };
import start from '../start.zh.json' with { type: 'json' };
import structure from '../structure.zh.ts';
import work from '../work.zh.json' with { type: 'json' };
import workspace from '../workspace.zh.json' with { type: 'json' };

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
