// Where each later moment stands: the page open, the rail's form and marks, how involved the person
// is. The sample gives the words; this gives the state the moment is at.
import type { Level, StudioPage, StudioRail } from '../types.ts';
import type { LaterMoment } from './later.ts';

export interface LaterDef {
  page: StudioPage;
  rail: StudioRail;
  level: Level;
  /** The agent is working while the moment is drawn. */
  busy?: boolean;
  /** The Live tab, when the page is Live. */
  tab?: 'app' | 'servers' | 'devices';
  /** The Extensions tab. */
  extTab?: 'in' | 'lib';
  /** The product is the extension project of the person's own. */
  author?: boolean;
}

const first: StudioRail = {
  form: 'places',
  marks: { work: { count: 1 } },
};
const releaseWaits: StudioRail = {
  form: 'places',
  marks: { work: { count: 1 }, release: { count: 1 } },
};
const week1: StudioRail = {
  form: 'places',
  marks: {
    work: { count: 3 },
    issues: { count: 2 },
    plan: { meta: 'v3' },
    release: { meta: '1.0' },
  },
};
const later: StudioRail = {
  form: 'places',
  marks: {
    work: { count: 3 },
    issues: { count: 4 },
    plan: { meta: 'v4' },
    release: { meta: '1.0.2' },
  },
};
const hurting: StudioRail = {
  form: 'places',
  marks: {
    work: { count: 2 },
    issues: { count: 5, hot: true },
    plan: { meta: 'v4' },
    release: { meta: '1.0.3' },
  },
};

const def = (page: StudioPage, rail: StudioRail, more: Partial<LaterDef> = {}): LaterDef => ({
  page,
  rail,
  level: 'guide',
  ...more,
});

export const LATER: Record<LaterMoment, LaterDef> = {
  building: def('work', first, { busy: true }),
  'agent-states': def('agents', first, { busy: true }),
  devserver: def('dev', first),
  devices: def('devices', first),
  release: def('release', releaseWaits),
  host: def('release', releaseWaits),
  live: def('live', week1, { tab: 'app' }),
  issues: def('issues', later),
  watch: def('live', later, { tab: 'app' }),
  servers: def('live', later, { tab: 'servers' }),
  livedevices: def('live', later, { tab: 'devices' }),
  setup: def('setup', later),
  work: def('work', later),
  batch: def('work', later),
  catchup: def('work', later),
  unplanned: def('work', later),
  revision: def('plan', later),
  hotfix: def('work', hurting, { busy: true }),
  releases: def('release', later),
  extensions: def('extensions', later, { extTab: 'in' }),
  upgrade: def('extensions', later),
  library: def('extensions', later, { extTab: 'lib' }),
  extpage: def('extensions', later),
  extadd: def('extensions', later),
  xbuild: def('extension', { form: 'loop', stage: 'build' }, { author: true }),
};
