import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu41Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu41d-${state}-${frame}`,
    title: `FU41d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU41Release' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu41Flows: Flow[] = [
  {
    key: '0811-fu41d-release',
    title: 'FU41d · release prerequisites and the person’s decision',
    steps: states.map((state) => ({
      scene: `0811-fu41d-${state}-admin`,
      caption: `Synthetic ${state}; no deployment runs.`,
    })),
  },
];
