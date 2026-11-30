// Made-up people, projects and actions for the "Who can do what" scenes (W9): a team's account
// as BuffApe's presets would shape it (Owner, Builder, Viewer), and someone alone in theirs.
// Every name and ID here is invented.
import type * as admin from '../../admin/src/prototype/views.ts';

const id = (n: number) => `01928c6e-9000-7000-8000-${String(n).padStart(12, '0')}`;

const MARCO = id(1);
const DEE = id(2);
const PRIYA = id(3);
const SAM = id(4);
const NIA = id(5);
const APP = id(11);
const SITE = id(12);

const action = (
  key: string,
  title: string,
  group: string,
): admin.RightsData['actions'][number] => ({
  key,
  title,
  group,
});

const actions = [
  action('projects.start_change', 'Start a change and build it', 'Projects'),
  action('projects.approve_plan', 'Approve a change’s plan', 'Projects'),
  action('projects.merge_change', 'Merge a change to Try it', 'Projects'),
  action('projects.go_live', 'Go live', 'Projects'),
  action('projects.roll_back', 'Roll back', 'Projects'),
  action('identity.list_rights', 'See who can do what', 'People'),
  action('identity.set_rights', 'Change a person’s rights', 'People'),
  action('identity.save_role', 'Change a role', 'People'),
  action('billing.set_limit', 'Change the monthly limit', 'Billing'),
];

const BUILDER = [
  'projects.start_change',
  'projects.approve_plan',
  'projects.merge_change',
  'identity.list_rights',
];

const roles: admin.RightsData['roles'] = [
  { key: 'owner', title: 'Owner', actions: actions.map((a) => a.key), preset: true, edited: false },
  { key: 'builder', title: 'Builder', actions: BUILDER, preset: true, edited: false },
  {
    key: 'viewer',
    title: 'Viewer',
    actions: ['identity.list_rights'],
    preset: true,
    edited: false,
  },
];

const parts: admin.RightsData['parts'] = [
  { type: 'project', id: APP, title: 'Riverbend app' },
  { type: 'project', id: SITE, title: 'Riverbend website' },
];

/** Dee, a Builder who may also go live on the app. */
const goLiveOnApp = { gives: 'projects.go_live', part: { type: 'project', id: APP } };

/** Riverbend Dental's account, seen by Marco, its owner. */
export const team: admin.RightsData = {
  tab: 'people',
  actions,
  roles,
  parts,
  selfId: MARCO,
  people: [
    { userId: MARCO, name: 'Marco Bellini', role: 'owner', rights: [] },
    { userId: DEE, name: 'Dee Okafor', role: 'builder', rights: [goLiveOnApp] },
    { userId: PRIYA, name: 'Priya Shah', role: 'builder', rights: [] },
    { userId: SAM, name: 'Sam Rivera', role: 'viewer', rights: [] },
  ],
};

/** The same account after Lena accepted an invitation to the website only: no account role. */
export const teamWithGuest: admin.RightsData = {
  ...team,
  people: [
    ...team.people,
    {
      userId: id(6),
      name: 'Lena Fischer',
      role: '',
      rights: [{ gives: 'builder', part: { type: 'project', id: SITE } }],
    },
  ],
};

/** Dee's rights being changed: rolling back the app too, and that right being picked. */
export const changingDee = {
  userId: DEE,
  draft: {
    role: 'builder',
    rights: [goLiveOnApp, { gives: 'projects.roll_back', part: { type: 'project', id: APP } }],
  },
};

/** The same, with a right being added. */
export const addingForDee = {
  userId: DEE,
  draft: { role: 'builder', rights: [goLiveOnApp] },
  adding: { gives: 'projects.roll_back', where: `project:${APP}` },
};

/** The roles, Builder changed for this account (it may roll back), and one of its own. */
export const teamRoles: admin.RightsData = {
  ...team,
  tab: 'roles',
  roles: [
    roles[0] as admin.RightsData['roles'][number],
    {
      ...(roles[1] as admin.RightsData['roles'][number]),
      actions: [...BUILDER, 'projects.roll_back'],
      edited: true,
    },
    roles[2] as admin.RightsData['roles'][number],
    {
      key: 'reviewer',
      title: 'reviewer',
      actions: ['projects.approve_plan', 'identity.list_rights'],
      preset: false,
      edited: true,
    },
  ],
};

/** Builder's actions being changed: approving plans off, rolling back on. */
export const changingBuilder = {
  key: 'builder',
  draft: [
    'projects.start_change',
    'projects.merge_change',
    'identity.list_rights',
    'projects.roll_back',
  ],
};

/** A new role of the account's own, being named. */
export const newRole = {
  key: null,
  name: 'reviewer',
  draft: ['projects.approve_plan', 'identity.list_rights'],
};

/** Nia, alone in Fernwood Yoga's account: every right is hers. */
export const alone: admin.RightsData = {
  ...team,
  parts: [{ type: 'project', id: APP, title: 'Fernwood Yoga app' }],
  selfId: NIA,
  people: [{ userId: NIA, name: 'Nia Brooks', role: 'owner', rights: [] }],
};
