import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import { emptyWorkPlan, smallWorkPlan, type WorkLook, workPlan } from './studio-work-data.ts';

const looks: readonly [WorkLook, string][] = [
  ['default', 'List with done and later folded'],
  ['milestone', 'By milestone with the current milestone open'],
  ['journey', 'By journey with active journeys first'],
  ['group-expanded', 'All 14 changes in the current milestone'],
  ['done-expanded', 'Done expanded in the list'],
  ['few', 'A plan with three changes'],
  ['empty', 'An empty plan'],
];

export const studioWorkScenes = looks.flatMap(([look, title]) =>
  [false, true].map((phone) => ({
    key: `studio-work-scale-${look}${phone ? '-phone' : ''}`,
    title: `Work · ${title}${phone ? ' · phone' : ''}`,
    group: 'Studio Work at scale',
    surface: 'admin',
    view: 'StudioWork',
    ...(phone ? { frame: 'phone' as const } : {}),
    props: {
      look,
      plan: look === 'few' ? smallWorkPlan : look === 'empty' ? emptyWorkPlan : workPlan,
    },
  })),
) satisfies SceneInput<{ admin: typeof admin }>[];
