import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu43Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu43d-${state}-${frame}`,
    title: `FU43d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU43AgentSetup' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu43Flows: Flow[] = [
  {
    key: '0811-fu43d-review',
    title: 'FU43d · Availability and setup guidance',
    steps: states.map((state) => ({
      scene: `0811-fu43d-${state}-phone`,
      caption: `Synthetic ${state}; discovery and setup remain unwired.`,
    })),
  },
];
