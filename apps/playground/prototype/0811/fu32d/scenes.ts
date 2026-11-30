import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';

export const fu32Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu32d-${state}-${frame}`,
    title: `FU32d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU32Questions' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];

export const fu32Flows: Flow[] = [
  {
    key: '0811-fu32d-one-choice',
    title: 'FU32d · delegate one choice only',
    steps: [
      {
        scene: '0811-fu32d-choice-admin',
        caption: 'Two unresolved choices. The level remains Guide.',
      },
      { scene: '0811-fu32d-pending-admin', caption: 'Only the requested question is pending.' },
      {
        scene: '0811-fu32d-failed-admin',
        caption: 'Failure leaves the question open with a retry.',
      },
      {
        scene: '0811-fu32d-delegated-admin',
        caption: 'One suggested answer; change it in chat. The other question stays open.',
      },
    ],
  },
];
