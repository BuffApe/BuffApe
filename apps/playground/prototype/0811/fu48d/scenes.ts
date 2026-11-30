import type { SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu48Scenes: SceneInput<{ admin: typeof admin }>[] = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu48d-${state}-${frame}`,
    title: `FU48 · larger tab and sort targets · ${state} · ${frame}`,
    group: '0.8.11 · FU48 drawing',
    surface: 'admin' as const,
    view: 'FU48Targets' as const,
    frame,
    props: { state },
  })),
);
