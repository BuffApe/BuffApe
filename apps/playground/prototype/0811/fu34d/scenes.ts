import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';

export const fu34Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu34d-${state}-${frame}`,
    title: `FU34d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU34Details' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu34Flows: Flow[] = [
  {
    key: '0811-fu34d-read',
    title: 'FU34d · read a whole change and journey',
    steps: states.map((state) => ({
      scene: `0811-fu34d-${state}-admin`,
      caption: `Read ${state} saved details. This drawing changes no product data.`,
    })),
  },
];
