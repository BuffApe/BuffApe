// The workbench studio, first half: the frame and the loop's moments (a fresh product to a plan
// changed from the prototype), each one scene in the viewer's "Workbench studio" group, in order.
// That list is the states panel. Nothing is wired: views with sample data.

import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type { LoopMoment } from '../admin/src/prototype/views.ts';
import { studioBriefScenes } from './studio-brief.ts';
import { studioSample } from './studio-sample.ts';

/** The moments and what the states panel calls them, in the order a person walks them. */
const MOMENTS: readonly [LoopMoment, string][] = [
  ['fresh', 'A fresh product'],
  ['agents', 'Agents: who does what'],
  ['brief', 'The brief'],
  ['autopilot', 'Autopilot: choices made for you'],
  ['plan', 'The plan and extensions'],
  ['brand', 'Three brand directions'],
  ['brand-picked', 'A direction, refined'],
  ['journeys', 'Journeys per role'],
  ['proto-v1', 'Prototype v1, playing'],
  ['proto-comment', 'A comment on a component'],
  ['proto-v2', 'Draft v2, compared'],
  ['approved', 'v2 approved'],
  ['proto-states', 'The prototype’s data states'],
  ['proto-lanes', 'Prototype lanes'],
  ['proto-drift', 'A lane behind Main'],
];

export const studioLoopScenes: SceneInput<{ admin: typeof admin }>[] = [
  ...MOMENTS.map(
    ([moment, title], i): SceneInput<{ admin: typeof admin }> => ({
      key: `studio-${moment}`,
      title: `${String(i + 1).padStart(2, '0')} · ${title}`,
      surface: 'admin',
      group: 'Workbench studio',
      view: 'StudioLoop',
      props: { moment, sample: studioSample },
    }),
  ),
  // The Brief with a long brief (one list here: another spread in scenes.ts passes TS2590).
  ...studioBriefScenes,
];
