// Passkeys for operators (W16, BuffApe's request; a prototype until the owner approves it):
// signing in with one (beside the password, waiting, closed, failed) and passkeys required with
// the way back for a lost one; with "Your sign-in" and the Owner's reset from `passkeys-yours.ts`.
// Added to the prototype in `scenes.ts`. Each console state also has a 390 px twin where the
// layout could break.
import type { Flow } from '@buffcore/config';
import { product, sampleQr } from './data/passkeys.ts';
import { both, type Scene, tap } from './passkeys-scene.ts';
import { yoursFlows, yoursScenes } from './passkeys-yours.ts';

const signIn = {
  product,
  env: 'production',
  step: 'password',
  onSignIn: tap,
  onVerify: tap,
  onBack: tap,
} as const;
const offer = { mode: 'offer', state: 'idle', onStart: tap, onCancel: tap } as const;
const require = {
  mode: 'require',
  state: 'idle',
  onStart: tap,
  onCancel: tap,
  onLost: tap,
} as const;

const signInScenes: Scene[] = [
  ...both('passkey-sign-in', 'Sign-in · a passkey beside the password (offer)', 'SignInView', {
    ...signIn,
    passkey: offer,
  }),
  ...both('passkey-sign-in-waiting', 'Sign-in · waiting for the browser’s prompt', 'SignInView', {
    ...signIn,
    passkey: { ...offer, state: 'waiting' },
  }),
  ...both(
    'passkey-sign-in-cancelled',
    'Sign-in · the prompt was closed: try again or the password',
    'SignInView',
    {
      ...signIn,
      passkey: { ...offer, state: 'cancelled' },
    },
  ),
  ...both(
    'passkey-sign-in-failed',
    'Sign-in · the passkey failed: try again or the password',
    'SignInView',
    {
      ...signIn,
      passkey: { ...offer, state: 'failed' },
    },
  ),
  ...both(
    'passkey-require',
    'Sign-in · passkeys required: the passkey alone, and the way back',
    'SignInView',
    {
      ...signIn,
      passkey: require,
    },
  ),
  ...both('passkey-require-waiting', 'Sign-in · required, waiting for the prompt', 'SignInView', {
    ...signIn,
    passkey: { ...require, state: 'waiting' },
  }),
  ...both(
    'passkey-require-failed',
    'Sign-in · required, the passkey failed: no password to fall back on',
    'SignInView',
    {
      ...signIn,
      passkey: { ...require, state: 'failed' },
    },
  ),
  ...both(
    'passkey-require-first',
    'Sign-in · passkeys required, no passkey yet: the password route for a first one',
    'SignInView',
    { ...signIn, passkey: require, withPassword: true },
  ),
  ...both(
    'passkey-require-first-refused',
    'Sign-in · the password route refused (an operator who has a passkey): the same words as a wrong password',
    'SignInSaying',
    { ...signIn, passkey: require, withPassword: true, say: 'refused' },
  ),
  ...both(
    'passkey-first-code',
    'Sign-in · a first passkey, two-step sign-in already on: the code after the password',
    'SignInView',
    { ...signIn, step: 'code', passkey: require },
  ),
  ...both(
    'first-passkey-two-step',
    'Sign-in · a first passkey: two-step sign-in set up now, for an operator who has none',
    'TwoFactorSetupView',
    {
      product,
      env: 'production',
      step: 'scan',
      qr: sampleQr,
      secret: 'JBSWY3DPEHPK3PXP',
      backupCodes: ['7Q4K-2MZD', 'X9PA-61WC', 'R3TE-8HNB', 'L5VY-0UJF'],
      onStart: tap,
      onVerify: tap,
      onSignOut: tap,
    },
  ),
  ...both(
    'passkey-lost',
    'Sign-in · lost every passkey: the password first, then a backup code',
    'RecoverPasskeyView',
    {
      product,
      env: 'production',
      onContinue: tap,
      onBack: tap,
    },
  ),
  ...both('passkey-lost-code', 'Sign-in · lost a passkey: the backup code step', 'SignInView', {
    ...signIn,
    step: 'code',
    recovering: true,
  }),
  ...both(
    'passkey-add-required',
    'Sign-in · add a passkey to continue (after a backup code)',
    'AddPasskeyView',
    {
      product,
      env: 'production',
      state: 'idle',
      suggestedName: 'This computer',
      onAdd: tap,
      onCancel: tap,
      onSignOut: tap,
    },
  ),
  ...both(
    'passkey-add-required-waiting',
    'Sign-in · adding a passkey, waiting for the prompt',
    'AddPasskeyView',
    {
      product,
      env: 'production',
      state: 'waiting',
      suggestedName: 'This computer',
      onAdd: tap,
      onCancel: tap,
      onSignOut: tap,
    },
  ),
  ...both(
    'passkey-add-required-failed',
    'Sign-in · adding a passkey did not work',
    'AddPasskeyView',
    {
      product,
      env: 'production',
      state: 'failed',
      suggestedName: 'This computer',
      onAdd: tap,
      onCancel: tap,
      onSignOut: tap,
    },
  ),
];

export const passkeysScenes: Scene[] = [...signInScenes, ...yoursScenes];

const signInFlows: Flow[] = [
  {
    key: 'passkey-sign-in',
    title: 'An operator signs in with a passkey',
    steps: [
      { scene: 'passkey-sign-in', caption: 'The passkey sits above the password, which stays.' },
      {
        scene: 'passkey-sign-in-waiting',
        caption: 'The browser’s own prompt opens; the page waits.',
      },
      {
        scene: 'passkey-sign-in-cancelled',
        caption: 'If the prompt is closed, nothing happened: try again, or use the password.',
      },
      {
        scene: 'passkey-sign-in-failed',
        caption: 'If the passkey fails, it says so the same way.',
      },
    ],
  },
  {
    key: 'first-passkey',
    title: 'Passkeys are required, and an operator has none yet (new, or reset)',
    steps: [
      {
        scene: 'passkey-require',
        caption: 'With require, the passkey alone, and one more way in.',
      },
      {
        scene: 'passkey-require-first',
        caption:
          'No passkey yet: the password. The server lets only an operator with none through.',
      },
      {
        scene: 'first-passkey-two-step',
        caption: 'Then two-step sign-in, set up now if the operator has none (a reset removed it).',
      },
      {
        scene: 'passkey-add-required',
        caption: 'Then a passkey must be added before the console opens.',
      },
      {
        scene: 'your-sign-in-one',
        caption: 'Your sign-in asks for a second one, so it never repeats.',
      },
    ],
  },
  {
    key: 'first-passkey-two-step-on',
    title: 'Passkeys are required, and an operator with two-step sign-in has no passkey yet',
    steps: [
      { scene: 'passkey-require-first', caption: 'The password route, as before.' },
      {
        scene: 'passkey-first-code',
        caption:
          'Two-step sign-in is already on, so the code from the authenticator app comes next.',
      },
      {
        scene: 'passkey-add-required',
        caption: 'Then a passkey must be added before the console opens.',
      },
    ],
  },
  {
    key: 'first-passkey-refused',
    title: 'An operator who has a passkey tries the password route',
    steps: [
      {
        scene: 'passkey-require-first-refused',
        caption:
          'It fails in the same words as a wrong password, so it tells a guesser nothing, and points at the passkey.',
      },
      { scene: 'passkey-require', caption: 'Back to the passkey, or to “Lost your passkey?”.' },
    ],
  },
  {
    key: 'passkey-lost',
    title: 'Passkeys are required, and one is lost',
    steps: [
      {
        scene: 'passkey-require',
        caption: 'With require there is no password: the passkey, and a way back.',
      },
      { scene: 'passkey-lost', caption: 'The way back: the password first.' },
      { scene: 'passkey-lost-code', caption: 'Then one of the backup codes saved at setup.' },
      {
        scene: 'passkey-add-required',
        caption: 'Nothing else opens until a new passkey is added.',
      },
      {
        scene: 'your-sign-in-one',
        caption: 'Then Your sign-in asks for a second passkey, so it never repeats.',
      },
    ],
  },
];

export const passkeysFlows: Flow[] = [...signInFlows, ...yoursFlows];
