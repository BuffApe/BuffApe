// The workbench studio, second half: building, running and extensions, each moment one scene in the
// viewer's "Workbench studio" group, numbered on from the loop's nineteen. That list is the states
// panel. Nothing is wired: views with sample data.

import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type { LaterMoment } from '../admin/src/prototype/views.ts';
import { studioLater } from './studio-later-sample.ts';

/** The moments and what the states panel calls them, in the order a person walks them. */
const MOMENTS: readonly [LaterMoment, string][] = [
  ['building', 'Work: the first build'],
  ['agent-states', 'Agents that need you'],
  ['devserver', 'Dev server, Docker stuck'],
  ['devices', 'Test devices'],
  ['release', 'The release, waiting for you'],
  ['host', 'Where it runs'],
  ['live', 'Live: the first week'],
  ['issues', 'Issues from production'],
  ['watch', 'Live: an unusual number'],
  ['servers', 'Live: your own servers'],
  ['livedevices', 'Live: devices'],
  ['setup', 'Setup: the live app’s checklist'],
  ['work', 'Work, M2 under way'],
  ['batch', 'The merge queue: a batch'],
  ['catchup', 'Catching up with Main'],
  ['unplanned', 'An unplanned change'],
  ['revision', 'Changing direction'],
  ['hotfix', 'Production hurting'],
  ['releases', 'Releases and servers'],
  ['extensions', 'Extensions in Notes'],
  ['upgrade', 'Upgrading BuffCore'],
  ['library', 'The library'],
  ['extpage', 'An extension’s page'],
  ['extadd', 'Adding a paid one'],
  ['xbuild', 'Making an extension'],
];

/** The loop has nineteen moments; these follow. */
const FIRST = 20;

export const studioLaterScenes: SceneInput<{ admin: typeof admin }>[] = MOMENTS.map(
  ([moment, title], i) => ({
    key: `studio-${moment}`,
    title: `${String(FIRST + i).padStart(2, '0')} · ${title}`,
    surface: 'admin',
    group: 'Workbench studio',
    view: 'StudioLater',
    props: { moment, sample: studioLater },
  }),
);
