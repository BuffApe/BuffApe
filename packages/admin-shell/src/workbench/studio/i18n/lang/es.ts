// Spanish: the studio's strings, loaded only when someone reads the studio in Spanish
// (`lang/index.ts`). This language's own files are listed here; nothing else names them.
import { workbenchApprovalSpanish } from '@buffcore/contracts/workbench';
import type { Messages } from '@buffcore/i18n';
import workbench from '../../../i18n/es.json' with { type: 'json' };
import activity from '../activity.es.json' with { type: 'json' };
import heart from '../community-heart.es.json' with { type: 'json' };
import communityReport from '../community-report.es.json' with { type: 'json' };
import communityUsage from '../community-usage.es.json' with { type: 'json' };
import communityVersion from '../community-version.es.json' with { type: 'json' };
import comp from '../comp.es.ts';
import content from '../content.es.json' with { type: 'json' };
import drawn from '../drawn.es.json' with { type: 'json' };
import files from '../files.es.json' with { type: 'json' };
import frame from '../frame.es.json' with { type: 'json' };
import fresh from '../fresh.es.json' with { type: 'json' };
import later from '../later.es.json' with { type: 'json' };
import levels from '../levels.es.json' with { type: 'json' };
import loop from '../loop.es.json' with { type: 'json' };
import marks from '../marks.es.json' with { type: 'json' };
import one from '../one.es.json' with { type: 'json' };
import prototype from '../prototype.es.json' with { type: 'json' };
import release from '../release.es.json' with { type: 'json' };
import save from '../save.es.json' with { type: 'json' };
import simple from '../simple.es.json' with { type: 'json' };
import snapshot from '../snapshot.es.json' with { type: 'json' };
import start from '../start.es.json' with { type: 'json' };
import structure from '../structure.es.ts';
import work from '../work.es.json' with { type: 'json' };
import workspace from '../workspace.es.json' with { type: 'json' };

const spanish: Messages = {
  ...workbench,
  ...workbenchApprovalSpanish,
  ...structure,
  ...comp,
  ...communityVersion,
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
  ...heart,
  ...communityUsage,
  ...communityReport,
};
export default spanish;
