// Russian (`ru`): the studio's strings, loaded when someone picks the language.
// A translation slice edits only this file and adds its own `<area>.ru.json` files beside
// `english.ts` (and the workbench's `workbench/i18n/ru.json`, and the approval words as
// `approval.ru.json` beside `english.ts`, the keys of contracts' `workbench-approval.en.ts`):
// import each file it writes below and spread it into the list. Until a file is listed, its area
// reads in English, key by key. BuffCore's own fill `packages/i18n/src/locales/ru.json`.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/ru.json' with { type: 'json' };
import approval from '../approval.ru.json' with { type: 'json' };
import comp from '../comp.ru.ts';
import drawn from '../drawn.ru.json' with { type: 'json' };
import files from '../files.ru.json' with { type: 'json' };
import frame from '../frame.ru.json' with { type: 'json' };
import fresh from '../fresh.ru.json' with { type: 'json' };
import later from '../later.ru.json' with { type: 'json' };
import levels from '../levels.ru.json' with { type: 'json' };
import loop from '../loop.ru.json' with { type: 'json' };
import marks from '../marks.ru.json' with { type: 'json' };
import one from '../one.ru.json' with { type: 'json' };
import prototype from '../prototype.ru.json' with { type: 'json' };
import questions from '../questions.ru.json' with { type: 'json' };
import release from '../release.ru.json' with { type: 'json' };
import save from '../save.ru.json' with { type: 'json' };
import simple from '../simple.ru.json' with { type: 'json' };
import snapshot from '../snapshot.ru.json' with { type: 'json' };
import start from '../start.ru.json' with { type: 'json' };
import structure from '../structure.ru.ts';
import work from '../work.ru.json' with { type: 'json' };
import workspace from '../workspace.ru.json' with { type: 'json' };

const messages: Messages = {
  ...workbench,
  ...approval,
  ...structure,
  ...comp,
  ...files,
  ...prototype,
  ...simple,
  ...release,
  ...questions,
  ...save,
  ...drawn,
  ...frame,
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
