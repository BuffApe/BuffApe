// E2's prototype (sign-up and sign-in for a product's own users) as scenes and flows, with the
// made-up data in `data/sign-up.ts`: sign-in with Apple and Google, its errors and the locked-out
// state; sign-up with email (the code, a weak password, a wrong code, an address that already has
// an account); recovery (the same answer for an address with no account); the product's first
// screen after sign-up; and the Owner's switch in Admin › Services. Added in `scenes.ts`.
import type { Flow, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import { minLength } from './data/pilot-app.ts';
import { names } from './data/services.ts';
import { googleOff, newcomer, signInOff, signInOn, unknownEmail } from './data/sign-up.ts';

type Views = { app: typeof app; admin: typeof admin };
type Scene = SceneInput<Views>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
const tap = () => {};

/** An app scene, its key prefixed and its props checked against its view. */
const inApp = <N extends keyof typeof app>(
  key: string,
  title: string,
  view: N,
  props: PropsOf<(typeof app)[N]>,
): Scene =>
  ({ key: `signup-${key}`, title: `Sign-up · ${title}`, surface: 'app', view, props }) as Scene;

/** A console scene, its key prefixed and its props checked against its view. */
const inAdmin = <N extends keyof typeof admin>(
  key: string,
  title: string,
  view: N,
  props: PropsOf<(typeof admin)[N]>,
): Scene =>
  ({ key: `signup-${key}`, title: `Sign-up · ${title}`, surface: 'admin', view, props }) as Scene;

const providers = ['apple', 'google'] as const;

const signIn = {
  step: 'password',
  email: '',
  password: '',
  code: '',
  onEmail: tap,
  onPassword: tap,
  onCode: tap,
  onSubmit: tap,
  onResend: tap,
  onBack: tap,
  onForgotPassword: tap,
  onSignUp: tap,
  providers,
  onProvider: tap,
} as const;
const typed = { ...signIn, email: newcomer.email, password: 'not-my-password' } as const;

const signUp = {
  step: 'form',
  name: '',
  email: '',
  password: '',
  code: '',
  minLength,
  onName: tap,
  onEmail: tap,
  onPassword: tap,
  onCode: tap,
  onSubmit: tap,
  onConfirm: tap,
  onResend: tap,
  onStart: tap,
  onBack: tap,
  providers,
  onProvider: tap,
  onTerms: tap,
  onPrivacy: tap,
} as const;
const filled = { ...signUp, ...newcomer, password: 'river-lantern-42' } as const;
const code = { ...filled, step: 'code', code: '' } as const;

const recover = {
  step: 'email',
  email: newcomer.email,
  code: '',
  password: '',
  minLength,
  onEmail: tap,
  onCode: tap,
  onPassword: tap,
  onSend: tap,
  onSave: tap,
  onSignIn: tap,
} as const;
const recoverCode = {
  ...recover,
  step: 'code',
  code: '274913',
  password: 'harbor-violet-8',
} as const;

const services = { production: true, onOpen: tap };
const page = {
  names,
  edits: {},
  replacing: [],
  onField: tap,
  onReplace: tap,
  onKeep: tap,
  onSave: tap,
  onTest: tap,
  onOn: tap,
  onOff: tap,
  onBack: tap,
};

export const signUpScenes: Scene[] = [
  // Sign in
  inApp('sign-in', 'sign in: Apple, Google or email', 'SignInView', signIn),
  inApp('sign-in-email-only', 'sign in: no provider on, email only', 'SignInView', {
    ...signIn,
    providers: [],
  }),
  inApp('sign-in-wrong', 'sign in: a wrong password', 'SignInSaying', { ...typed, say: 'wrong' }),
  inApp('sign-in-locked', 'sign in: locked out for a while', 'SignInView', {
    ...typed,
    password: '',
    locked: { minutes: 15 },
  }),
  // Sign up with email
  inApp('form', 'sign up: Apple, Google or email', 'SignUpView', signUp),
  inApp('form-filled', 'sign up: the details filled', 'SignUpView', filled),
  inApp('weak-short', 'sign up: a password too short', 'SignUpView', {
    ...filled,
    password: 'short',
    error: 'tooShort',
  }),
  inApp('weak-common', 'sign up: a password found in leaks', 'SignUpView', {
    ...filled,
    password: 'password123',
    error: 'tooCommon',
  }),
  inApp('code', 'sign up: the code that confirms the email', 'SignUpView', code),
  inApp('address-taken', 'sign up: an address with an account (the same screen)', 'SignUpView', {
    ...code,
    email: 'ana.rivera@example.test',
  }),
  inApp('wrong-code', 'sign up: a wrong code', 'SignUpView', {
    ...code,
    code: '111111',
    error: 'wrongCode',
  }),
  inApp('done', 'sign up: done, the shell’s default', 'SignUpView', { ...filled, step: 'done' }),
  inApp('first-screen', 'sign up: the product’s first screen (the slot)', 'FirstNoteView', {
    name: newcomer.name,
    onWrite: tap,
    onLater: tap,
  }),
  // Recovery
  inApp('recover-email', 'recover: the email', 'ForgotPasswordView', recover),
  inApp('recover-code', 'recover: the code and a new password', 'ForgotPasswordView', recoverCode),
  inApp(
    'recover-no-account',
    'recover: an address with no account (the same screen)',
    'ForgotPasswordView',
    {
      ...recover,
      step: 'code',
      email: unknownEmail,
    },
  ),
  inApp('recover-done', 'recover: done, sign in again', 'ForgotPasswordView', {
    ...recover,
    step: 'done',
  }),
  // The Owner's switch
  inAdmin('admin-off', 'Services: Apple and Google set up, neither on', 'ServicesView', {
    ...services,
    services: signInOff,
  }),
  inAdmin('admin-on', 'Services: Apple and Google on', 'ServicesView', {
    ...services,
    services: signInOn,
  }),
  inAdmin('admin-google', 'Services › Google: Apple first', 'ServiceView', {
    ...page,
    service: googleOff,
    needsFirst: 'admin.services.names.apple',
  }),
];

export const signUpFlows: Flow[] = [
  {
    key: 'signup-email',
    title: 'Sign up with email',
    steps: [
      { scene: 'signup-sign-in', caption: 'Sign-in offers Apple, Google, email, and sign-up.' },
      {
        scene: 'signup-form',
        caption: 'Apple and Google sign up too; or a name, email, password.',
      },
      { scene: 'signup-form-filled', caption: 'The password’s rule is shown before it’s typed.' },
      {
        scene: 'signup-code',
        caption: 'A code confirms the email; a taken address sees the same.',
      },
      { scene: 'signup-done', caption: 'Done: the shell’s default when the product has no slot.' },
      { scene: 'signup-first-screen', caption: 'Or the product’s own first screen.' },
    ],
  },
  {
    key: 'signup-recover',
    title: 'Recover an account',
    steps: [
      { scene: 'signup-sign-in-locked', caption: 'Locked out: a reset works at once.' },
      { scene: 'signup-recover-email', caption: 'The email first.' },
      { scene: 'signup-recover-no-account', caption: 'No account? The same answer, no email.' },
      { scene: 'signup-recover-code', caption: 'The code and a new password.' },
      { scene: 'signup-recover-done', caption: 'Every session ended; sign in again.' },
    ],
  },
];
