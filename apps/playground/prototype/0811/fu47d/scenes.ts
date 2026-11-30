import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu47Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu47d-${state}-${frame}`,
    title: `FU47d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU47Unavailable' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu47Flows: Flow[] = [
  {
    key: '0811-fu47d-reasons',
    title: 'FU47d · unavailable controls and truthful reasons',
    steps: states.map((state) => ({
      scene: `0811-fu47d-${state}-phone`,
      caption: `Sample ${state}; no release, policy or rights action.`,
    })),
  },
];
