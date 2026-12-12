// Korean (`ko`): the studio's strings, loaded only when someone reads the studio in Korean
// (`lang/index.ts`). This language's own files are listed here; nothing else names them.
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/ko.json' with { type: 'json' };
import activity from '../activity.ko.json' with { type: 'json' };
import approval from '../approval.ko.json' with { type: 'json' };
import comp from '../comp.ko.json' with { type: 'json' };
import content from '../content.ko.json' with { type: 'json' };
import drawn from '../drawn.ko.json' with { type: 'json' };
import files from '../files.ko.json' with { type: 'json' };
import frame from '../frame.ko.json' with { type: 'json' };
import fresh from '../fresh.ko.json' with { type: 'json' };
import later from '../later.ko.json' with { type: 'json' };
import levels from '../levels.ko.json' with { type: 'json' };
import loop from '../loop.ko.json' with { type: 'json' };
import marks from '../marks.ko.json' with { type: 'json' };
import one from '../one.ko.json' with { type: 'json' };
import prototype from '../prototype.ko.json' with { type: 'json' };
import release from '../release.ko.json' with { type: 'json' };
import save from '../save.ko.json' with { type: 'json' };
import simple from '../simple.ko.json' with { type: 'json' };
import snapshot from '../snapshot.ko.json' with { type: 'json' };
import start from '../start.ko.json' with { type: 'json' };
import structure from '../structure.ko.json' with { type: 'json' };
import work from '../work.ko.json' with { type: 'json' };
import workspace from '../workspace.ko.json' with { type: 'json' };

const messages: Messages = {
  ...workbench,
  ...approval,
  ...structure,
  ...comp,
  ...content,
  ...files,
  ...prototype,
  ...simple,
  ...release,
  ...save,
  ...drawn,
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
