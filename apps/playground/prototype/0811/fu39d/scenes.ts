import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
/** An older approved version draws the same as no approval (both "needs approval"): one scene. */
export const drawnStates = states.filter((state) => state !== 'old-version');
export const fu39Scenes = drawnStates.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu39d-${state}-${frame}`,
    title: `FU39d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU39Work' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu39Flows: Flow[] = [
  {
    key: '0811-fu39d-work',
    title: 'FU39d · what coding waits for',
    steps: drawnStates.map((state) => ({
      scene: `0811-fu39d-${state}-admin`,
      caption: `Sample ${state}; no coding agent runs.`,
    })),
  },
];
