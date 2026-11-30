import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../../../admin/src/prototype/views.ts';
import { states } from './seeds.ts';
export const fu37Scenes = states.flatMap((state) =>
  (['admin', 'phone'] as const).map((frame) => ({
    key: `0811-fu37d-${state}-${frame}`,
    title: `FU37d · ${state} · ${frame}`,
    surface: 'admin' as const,
    group: '0.8.11 drawings',
    view: 'FU37Snapshot' as const,
    frame,
    props: { state },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
export const fu37Flows: Flow[] = [
  {
    key: '0811-fu37d-snapshot',
    title: 'FU37d · save, snapshot, record, review',
    steps: [
      'unsaved',
      'idle',
      'serversNeeded',
      'running',
      'failed',
      'stopped',
      'passed',
      'recorded',
    ].map((state) => ({
      scene: `0811-fu37d-${state}-admin`,
      caption: `Sample ${state} state. No real snapshot, recording or approval.`,
    })),
  },
];
