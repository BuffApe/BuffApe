// The later moments of the studio: building, running and extensions. The moments the states panel
// lists after the loop's, and the sample each draws.

import type {
  AddSample,
  AuthorSample,
  ExtensionsSample,
  UpgradeSample,
} from '../extensions/types.ts';
import type { LoopSample } from '../loop/types.ts';
import type {
  AgentAlert,
  DevicesSample,
  DevSample,
  IssuesSample,
  LiveSample,
  ReleaseSample,
  ReleasesSample,
  ServerStatus,
  SetupSample,
  UsageSample,
} from '../run/types.ts';
import type { AgentMessage, StudioProduct } from '../types.ts';
import type { PlanHistory, Revision, WorkView } from './types.ts';

export const LATER_MOMENTS = [
  'building',
  'agent-states',
  'devserver',
  'devices',
  'release',
  'host',
  'live',
  'issues',
  'watch',
  'servers',
  'livedevices',
  'setup',
  'work',
  'batch',
  'catchup',
  'unplanned',
  'revision',
  'hotfix',
  'releases',
  'extensions',
  'upgrade',
  'library',
  'extpage',
  'extadd',
  'xbuild',
] as const;
export type LaterMoment = (typeof LATER_MOMENTS)[number];

/** The moments that are the board: Work in its different weeks. */
export type WorkMoment = 'building' | 'work' | 'batch' | 'catchup' | 'unplanned' | 'hotfix';

/** Everything the later pages draw, for one sample product. */
export interface LaterSample {
  product: StudioProduct;
  /** The loop's own sample: the Agents page is the loop's, with what needs the person above it. */
  loop: LoopSample;
  work: Record<WorkMoment, WorkView>;
  plan: { view: WorkView; revision: Revision; history: readonly PlanHistory[]; v: string };
  alerts: readonly AgentAlert[];
  dev: DevSample;
  devices: DevicesSample;
  release: ReleaseSample;
  releases: ReleasesSample;
  live: Record<'live' | 'watch', LiveSample>;
  servers: readonly ServerStatus[];
  usage: UsageSample;
  issues: IssuesSample;
  setup: SetupSample;
  ext: ExtensionsSample;
  /** The playground scene of each extension's own app screen, for its page. */
  extScenes: Record<string, string>;
  /** The extension whose page the moments open. */
  extOpen: string;
  add: AddSample;
  upgrade: UpgradeSample;
  author: AuthorSample;
  /** The agent's panel for each moment. */
  talk: Record<LaterMoment, readonly AgentMessage[]>;
}
