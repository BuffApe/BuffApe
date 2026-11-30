import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu40Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu40d-${state}-${frame}`,
    title: `FU40d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU40Recovery' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu40Flows: Flow[] = [
  {
    key: '0811-fu40d-recovery',
    title: 'FU40d · recover without granting access',
    steps: states.map((state) => ({
      scene: `0811-fu40d-${state}-admin`,
      caption: `Sample ${state}; no command or file operation runs.`,
    })),
  },
];
