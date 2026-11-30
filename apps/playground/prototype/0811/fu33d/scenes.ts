import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';

export const fu33Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu33d-${state}-${frame}`,
    title: `FU33d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU33Replies' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu33Flows: Flow[] = [
  {
    key: '0811-fu33d-read',
    title: 'FU33d · read structured replies',
    steps: states.map((state) => ({
      scene: `0811-fu33d-${state}-admin`,
      caption: `Read the ${state} sample reply. No real agent runs.`,
    })),
  },
];
