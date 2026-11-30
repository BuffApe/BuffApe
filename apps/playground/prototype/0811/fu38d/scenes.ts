import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu38Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu38d-${state}-${frame}`,
    title: `FU38d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU38Preview' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu38Flows: Flow[] = [
  {
    key: '0811-fu38d-console',
    title: 'FU38d · console preview availability',
    steps: states.map((state) => ({
      scene: `0811-fu38d-${state}-admin`,
      caption: `Sample ${state} state; no live preview or viewer.`,
    })),
  },
];
