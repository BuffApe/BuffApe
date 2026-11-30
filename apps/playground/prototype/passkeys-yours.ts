// "Your sign-in" and an Owner's reset (W16; a prototype until the owner approves it): the
// operator menu's new row, an operator's passkeys (none, one, two, adding, removing) and Operators
// with "Reset sign-in". Joined to the sign-in scenes in `passkeys.ts`.
import type { Flow } from '@buffcore/config';
import { laptop, me, operators, phone, product } from './data/passkeys.ts';
import { both, type Scene, view } from './passkeys-scene.ts';

const yours = {
  product,
  policy: 'offer',
  twoFactor: { enabled: true, backupCodesLeft: 8 },
  passkeys: [laptop, phone],
} as const;
const list = {
  passkeyCounts: { u_olivia: 2, u_ana: 2, u_tomas: 0 },
  operators,
  availableRoles: ['owner', 'support'],
  selfId: 'u_olivia',
} as const;

export const yoursScenes: Scene[] = [
  ...both(
    'your-sign-in-menu',
    'Operator menu · “Your sign-in” above Sign out',
    'YourSignInMenuScene',
    me,
  ),
  ...both('your-sign-in-none', 'Your sign-in · no passkey yet', 'YourSignInScene', {
    ...yours,
    passkeys: [],
  }),
  ...both('your-sign-in-one', 'Your sign-in · one passkey: add a second', 'YourSignInScene', {
    ...yours,
    passkeys: [laptop],
  }),
  ...both('your-sign-in-two', 'Your sign-in · two passkeys', 'YourSignInScene', yours),
  ...both(
    'your-sign-in-no-two-step',
    'Your sign-in · two-step sign-in off: passkeys wait for it',
    'YourSignInScene',
    {
      ...yours,
      twoFactor: { enabled: false, backupCodesLeft: 0 },
      passkeys: [],
    },
  ),
  ...both(
    'your-sign-in-none-require',
    'Your sign-in · passkeys required and none yet',
    'YourSignInScene',
    {
      ...yours,
      policy: 'require',
      passkeys: [],
    },
  ),
  ...both('your-sign-in-adding', 'Your sign-in · adding a passkey: naming it', 'YourSignInScene', {
    ...yours,
    adding: { name: 'Security key', state: 'idle' },
  }),
  ...both(
    'your-sign-in-adding-waiting',
    'Your sign-in · adding a passkey, waiting for the prompt',
    'YourSignInScene',
    {
      ...yours,
      adding: { name: 'Security key', state: 'waiting' },
    },
  ),
  ...both(
    'your-sign-in-adding-failed',
    'Your sign-in · adding a passkey did not work',
    'YourSignInScene',
    {
      ...yours,
      adding: { name: 'Security key', state: 'failed' },
    },
  ),
  ...both(
    'your-sign-in-removing',
    'Your sign-in · asking before removing one of two',
    'YourSignInScene',
    {
      ...yours,
      removing: phone.id,
    },
  ),
  ...both(
    'your-sign-in-removing-last',
    'Your sign-in · removing the last passkey when they are required',
    'YourSignInScene',
    {
      ...yours,
      policy: 'require',
      passkeys: [laptop],
      removing: laptop.id,
    },
  ),

  view(
    'operators-reset',
    'Operators › passkeys required: an Owner can reset another’s sign-in',
    'OperatorsResetScene',
    {
      ...list,
      selectedId: 'u_ana',
    },
  ),
  view(
    'operators-reset-asking',
    'Operators › asking before resetting someone’s sign-in',
    'OperatorsResetScene',
    { ...list, selectedId: 'u_ana', asking: 'u_ana' },
  ),
  // The list's columns (DataList) don't fit 390 px: the phone shows the selected operator alone.
  view(
    'operators-reset-asking-phone',
    'Operators › asking before resetting someone’s sign-in · at 390 px, the operator alone',
    'OperatorsResetScene',
    { ...list, selectedId: 'u_ana', asking: 'u_ana', detailOnly: true },
    'phone',
  ),
  view(
    'operators-reset-none',
    'Operators › an operator with no passkey and no two-step sign-in: the reset says so',
    'OperatorsResetScene',
    { ...list, selectedId: 'u_tomas' },
  ),
  view(
    'operators-reset-unknown',
    'Operators › the passkey count is not known: it says Unknown, never none',
    'OperatorsResetScene',
    { ...list, passkeyCounts: {}, selectedId: 'u_ana' },
  ),
  view(
    'operators-reset-self',
    'Operators › an Owner can’t reset their own sign-in',
    'OperatorsResetScene',
    {
      ...list,
      selectedId: 'u_olivia',
    },
  ),
];

export const yoursFlows: Flow[] = [
  {
    key: 'your-sign-in',
    title: 'An operator manages their passkeys',
    steps: [
      { scene: 'your-sign-in-menu', caption: 'From the operator menu: Your sign-in.' },
      {
        scene: 'your-sign-in-no-two-step',
        caption: 'Passkeys wait for two-step sign-in, whose backup codes are the way back.',
      },
      { scene: 'your-sign-in-adding', caption: 'Adding one: a name, then the browser’s prompt.' },
      { scene: 'your-sign-in-two', caption: 'Two passkeys: when each was added and last used.' },
      { scene: 'your-sign-in-removing', caption: 'Removing asks first, and says what is left.' },
    ],
  },
  {
    key: 'owner-resets-sign-in',
    title: 'An Owner resets an operator’s sign-in',
    steps: [
      { scene: 'operators-reset', caption: 'With require on, Operators gains a Sign-in panel.' },
      {
        scene: 'operators-reset-asking',
        caption: 'Resetting asks first, and says what the operator does next.',
      },
    ],
  },
];
