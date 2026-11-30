import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu42Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu42d-${state}-${frame}`,
    title: `FU42d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU42BrandSave' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu42Flows: Flow[] = [
  {
    key: '0811-fu42d-review',
    title: 'FU42d · Brand save warning and file review',
    steps: states.map((state) => ({
      scene: `0811-fu42d-${state}-phone`,
      caption: `Synthetic ${state}; no files are saved.`,
    })),
  },
];
