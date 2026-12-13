import { workbenchApprovalEnglish as approval } from '@buffcore/contracts/workbench';
import type { Messages } from '@buffcore/i18n';
import workbench from '../../i18n/en.ts';
import activity from './activity.en.ts';
import heart from './community-heart.en.ts';
import communityReport from './community-report.en.ts';
import communityUsage from './community-usage.en.ts';
import communityVersion from './community-version.en.ts';
import comp from './comp.en.ts';
import content from './content.en.ts';
import drawn from './drawn.en.ts';
import files from './files.en.ts';
import frame from './frame.en.ts';
import fresh from './fresh.en.ts';
import later from './later.en.ts';
import levels from './levels.en.ts';
import loop from './loop.en.ts';
import marks from './marks.en.ts';
import one from './one.en.ts';
import prototype from './prototype.en.ts';
import release from './release.en.ts';
import save from './save.en.ts';
import simple from './simple.en.ts';
import snapshot from './snapshot.en.ts';
import start from './start.en.ts';
import structure from './structure.en.ts';
import work from './work.en.ts';
import workspace from './workspace.en.ts';

/**
 * The studio's strings in English: the workbench's, the approval words', the frame's, the loop's
 * pages' and the product's places'. The bundle carries English alone; every other language loads
 * when someone picks it (`lang/`). To add an area: write `<area>.en.ts` and spread it here, then add
 * `<area>.<code>.json` to each language's loader in `lang/`.
 */
export const studioEnglish: Messages = {
  ...workbench,
  ...approval,
  ...structure,
  ...comp,
  ...communityVersion,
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
  ...heart,
  ...communityUsage,
  ...communityReport,
};
