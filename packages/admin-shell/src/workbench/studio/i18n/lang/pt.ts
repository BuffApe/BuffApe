// Portuguese, Brazilian (`pt-BR`): the studio's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.pt.json` files beside
// `english.ts` (and the workbench's `workbench/i18n/pt.json`, and the approval words as
// `approval.pt.json` beside `english.ts`, the keys of contracts' `workbench-approval.en.ts`):
// import each file it writes below and spread it into the list. Until a file is listed, its area
// reads in English, key by key. BuffCore's own fill `packages/i18n/src/locales/pt.json`.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/pt.json' with { type: 'json' };
import activity from '../activity.pt.json' with { type: 'json' };
import approval from '../approval.pt.json' with { type: 'json' };
import comp from '../comp.pt.ts';
import content from '../content.pt.json' with { type: 'json' };
import drawn from '../drawn.pt.json' with { type: 'json' };
import files from '../files.pt.json' with { type: 'json' };
import frame from '../frame.pt.json' with { type: 'json' };
import fresh from '../fresh.pt.json' with { type: 'json' };
import later from '../later.pt.json' with { type: 'json' };
import levels from '../levels.pt.json' with { type: 'json' };
import loop from '../loop.pt.json' with { type: 'json' };
import marks from '../marks.pt.json' with { type: 'json' };
import one from '../one.pt.json' with { type: 'json' };
import prototype from '../prototype.pt.json' with { type: 'json' };
import release from '../release.pt.json' with { type: 'json' };
import save from '../save.pt.json' with { type: 'json' };
import simple from '../simple.pt.json' with { type: 'json' };
import snapshot from '../snapshot.pt.json' with { type: 'json' };
import start from '../start.pt.json' with { type: 'json' };
import structure from '../structure.pt.ts';
import work from '../work.pt.json' with { type: 'json' };
import workspace from '../workspace.pt.json' with { type: 'json' };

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
