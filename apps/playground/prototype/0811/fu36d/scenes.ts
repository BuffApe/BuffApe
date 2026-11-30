import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu36Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu36d-${state}-${frame}`,
    title: `FU36d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU36Levels' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu36Flows: Flow[] = [
  {
    key: '0811-fu36d-level',
    title: 'FU36d · a level-only save',
    steps: ['guide', 'upgrade', 'refused', 'saved', 'downgrade', 'downgradeRefused'].map(
      (state) => ({
        scene: `0811-fu36d-${state}-admin`,
        caption: `Sample ${state} state. No real level or authority changes.`,
      }),
    ),
  },
];
