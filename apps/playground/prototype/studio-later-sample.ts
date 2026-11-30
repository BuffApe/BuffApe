// The workbench studio's later sample: Notes after its first build, in its first weeks live, and
// making an extension. The loop's sample (studio-sample.ts) gives the product and its agents.
import type { LaterSample } from '../admin/src/prototype/views.ts';
import { building } from './studio-later-sample-build.ts';
import { add, author, ext, extScenes, upgrade } from './studio-later-sample-ext.ts';
import { issues, liveFirst, liveWatch } from './studio-later-sample-live.ts';
import { history, revision } from './studio-later-sample-plan.ts';
import {
  alerts,
  dev,
  devices,
  release,
  releases,
  servers,
  setup,
  usage,
} from './studio-later-sample-run.ts';
import { laterTalk } from './studio-later-sample-talk.ts';
import { batch, catchup, hotfix, planView, unplanned, work } from './studio-later-sample-work.ts';
import { studioSample } from './studio-sample.ts';

export const studioLater: LaterSample = {
  product: studioSample.product,
  loop: studioSample,
  work: { building, work, batch, catchup, unplanned, hotfix },
  plan: { view: planView, revision, history, v: 'v4' },
  alerts,
  dev,
  devices,
  release,
  releases,
  live: { live: liveFirst, watch: liveWatch },
  servers,
  usage,
  issues,
  setup,
  ext,
  extScenes,
  extOpen: 'payments',
  add,
  upgrade,
  author,
  talk: laterTalk,
};
