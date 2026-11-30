import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu49Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu49d-${state}-${frame}`,
    title: `FU49d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU49Orientation' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu49Flows: Flow[] = [
  {
    key: '0811-fu49d-orientation',
    title: 'FU49d · tablet orientation',
    steps: states.map((state) => ({
      scene: `0811-fu49d-${state}-phone`,
      caption: `Sample ${state}; local preview only.`,
    })),
  },
];
