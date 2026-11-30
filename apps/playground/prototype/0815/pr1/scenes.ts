import type { SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { prototypeSample, states } from './data.ts';

export const pr1Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0815-pr1-${state}-${frame}`,
    title: `Prototype home · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: 'Workbench studio',
    view: 'PR1Prototype' as const,
    frame,
    props: { state, sample: prototypeSample(state) },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
