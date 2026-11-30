// The calm studio: the served frame and pages as `ape ui` draws them, one scene per look, wide and
// on a phone. The header's one row, the settings gear, Agents and Plan are the pages a person sees most.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type { PolishLook } from './studio-polish-data.ts';

const looks: readonly [PolishLook, string][] = [
  ['work', 'Work, with the header on one row'],
  ['settings', 'The settings gear: level, this computer, help'],
  ['agents', 'Agents: the default ready, a second agent not found'],
  ['agents-two-ready', 'Agents: two agents ready, a job each'],
  ['plan', 'Plan: ten milestones, the current one open'],
  ['plan-empty', 'Plan: nothing planned yet'],
  ['board', 'Work as a board, a lane per milestone'],
  ['board-flat', 'Work as a board, no lanes'],
  ['board-journey', 'Work as a board, a lane per journey'],
];
// Only these are drawn on a phone too: Work's own phone list is drawn by its scenes
// (studio-work-scale-*-phone), and the board's lanes read the same on a phone.
const phone = new Set<PolishLook>([
  'settings',
  'agents',
  'agents-two-ready',
  'plan',
  'plan-empty',
  'board',
]);

export const studioPolishScenes: SceneInput<{ admin: typeof admin }>[] = looks.flatMap(
  ([look, title]) => [
    {
      key: `studio-calm-${look}`,
      title: `Calm · ${title}`,
      surface: 'admin' as const,
      group: 'Studio, calm',
      view: 'StudioPolish' as const,
      props: { look },
    },
    ...(!phone.has(look)
      ? []
      : [
          {
            key: `studio-calm-${look}-phone`,
            title: `Calm · ${title} · phone`,
            surface: 'admin' as const,
            group: 'Studio, calm',
            view: 'StudioPolish' as const,
            frame: 'phone' as const,
            props: { look },
          },
        ]),
  ],
);
