import type { Viewer } from '@buffcore/contracts/workbench';
import type { LoopSample } from '../admin/src/prototype/views.ts';

export type HostPartsState = 'filled' | 'absent' | 'loading' | 'failed' | 'limited' | 'phone';
export interface StudioHostPartsProps {
  state: HostPartsState;
  viewer: Viewer;
  sample: Pick<LoopSample, 'product' | 'agents' | 'roles'>;
  usage: { remaining: number; limit: number };
  /** The existing Agents page shows this artifact path. */
  files: readonly string[];
}

/** Every sample value travels in the scene's props, including the studio around the parts. */
export function hostPartsData(state: HostPartsState): StudioHostPartsProps {
  return {
    state,
    viewer:
      state === 'limited'
        ? { name: 'Example reviewer', role: 'reviewer', rights: ['comment'] }
        : { name: 'Example owner', role: 'owner', rights: 'all', own: true },
    sample: {
      product: {
        name: 'Example project',
        branch: 'main',
        machine: 'Example machine',
        agent: { name: 'Example agent', line: 'Ready to help' },
      },
      agents: [
        {
          id: 'example',
          name: 'Example agent',
          by: 'Example team',
          state: 'ready',
          auth: 'plan',
          job: 'default',
        },
      ],
      roles: [{ id: 'loop' }, { id: 'coding' }, { id: 'validation' }],
    },
    usage: { remaining: 2.5, limit: 10 },
    files: ['plan/agents.md'],
  };
}
