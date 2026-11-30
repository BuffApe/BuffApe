// Who can do what in an account (W9) as scenes and a flow, with the made-up data in
// `data/rights.ts`: the people and the roles, someone invited to one project only (no account
// role), a person's rights and a role's actions being changed, asking first, and someone alone in
// their account. Approved (BC-D29) and wired: the console's `RightsScreen`. Added to the
// prototype in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import {
  addingForDee,
  alone,
  changingBuilder,
  changingDee,
  newRole,
  team,
  teamRoles,
  teamWithGuest,
} from './data/rights.ts';

const scene = (
  key: string,
  title: string,
  props: admin.RightsSceneProps,
): SceneInput<{ admin: typeof admin }> => ({
  key,
  title,
  surface: 'admin',
  view: 'RightsScene',
  props,
});

export const rightsScenes: SceneInput<{ admin: typeof admin }>[] = [
  scene(
    'rights-people',
    'Who can do what · the people, each with a role and what else they can do',
    team,
  ),
  scene(
    'rights-people-invited',
    'Who can do what · someone invited to one project only, with no account role',
    teamWithGuest,
  ),
  scene('rights-person', 'Who can do what · one person’s rights, giving a right on one project', {
    ...team,
    person: addingForDee,
  }),
  scene('rights-asking', 'Who can do what · changing a person’s rights asks first', {
    ...team,
    person: changingDee,
    asking: true,
  }),
  scene(
    'rights-roles',
    'Who can do what › Roles · presets, one changed here, one the account’s own',
    teamRoles,
  ),
  scene('rights-role', 'Who can do what › Roles · a preset’s actions being changed', {
    ...teamRoles,
    role: changingBuilder,
  }),
  scene('rights-role-new', 'Who can do what › Roles · a new role of the account’s own', {
    ...teamRoles,
    role: newRole,
  }),
  scene('rights-alone', 'Who can do what · alone in the account: every right', alone),
];

export const rightsFlows: Flow[] = [
  {
    key: 'rights',
    title: 'Give one person the go-live right on one project',
    steps: [
      {
        scene: 'rights-people',
        caption: 'Each person has a role; Dee can also go live on the app.',
      },
      { scene: 'rights-person', caption: 'Marco gives Dee one more right, on one project only.' },
      { scene: 'rights-asking', caption: 'It asks first, saying what Dee will be able to do.' },
      { scene: 'rights-roles', caption: 'A role is a set of actions; Owner holds them all.' },
      { scene: 'rights-role', caption: 'Changing a preset changes it for this account only.' },
      { scene: 'rights-alone', caption: 'Alone in an account, a person holds every right.' },
    ],
  },
];
