import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu35Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu35d-${state}-${frame}`,
    title: `FU35d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU35Save' as const,
    frame,
    props: { state },
    layoutExceptions: [
      {
        kind: 'gap' as const,
        element: 'input ""',
        reason:
          'The file checkbox keeps the browser’s own margin (15 px to its name, not 16); a drawing, left as drawn.',
      },
    ],
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu35Flows: Flow[] = [
  {
    key: '0811-fu35d-save',
    title: 'FU35d · review, refuse and retry a save',
    steps: ['preview', 'reviewed', 'saving', 'refused', 'retry', 'saved', 'stale'].map((state) => ({
      scene: `0811-fu35d-${state}-admin`,
      caption: `Sample ${state} state. No real files or commits.`,
    })),
  },
];
