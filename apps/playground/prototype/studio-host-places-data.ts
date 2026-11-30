import type {
  IssuesSample,
  SetupSample,
} from '../../../packages/admin-shell/src/workbench/studio/run/types.ts';
import type { AgentMessage } from '../../../packages/admin-shell/src/workbench/studio/types.ts';
import type { LaterSample } from '../admin/src/prototype/views.ts';
import { studioLater } from './studio-later-sample.ts';

export type HostPlacesState = 'setup-end' | 'issues-top' | 'setup-phone' | 'setup-none';
export interface StudioHostPlacesProps {
  state: HostPlacesState;
  page: 'setup' | 'issues';
  /** Whether the host registered a part at the page's place. */
  part: boolean;
  product: LaterSample['product'];
  setup: SetupSample;
  issues: IssuesSample;
  talk: readonly AgentMessage[];
}

/** Every sample value travels in the scene's props, including the studio around the parts. */
export function hostPlacesData(state: HostPlacesState): StudioHostPlacesProps {
  const page = state === 'issues-top' ? 'issues' : 'setup';
  return {
    state,
    page,
    part: state !== 'setup-none',
    product: studioLater.product,
    setup: studioLater.setup,
    issues: studioLater.issues,
    talk: studioLater.talk[page],
  };
}
