// A new password found in known leaks, said as it's typed (round 9): the app's sign-up and reset,
// and the console's reset, each with the product's mode `refuse` (the button stays off) and `warn`
// (the line says it; the button works). Made-up data from `data/pilot-app.ts` and
// `data/sign-up.ts`. Added to the prototype in `scenes.ts`.
import type { SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import { email, minLength, operatorEmail } from './data/pilot-app.ts';
import { newcomer } from './data/sign-up.ts';

type Views = { app: typeof app; admin: typeof admin };
type Scene = SceneInput<Views>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
const tap = () => {};

const inApp = <N extends keyof typeof app>(
  key: string,
  title: string,
  view: N,
  props: PropsOf<(typeof app)[N]>,
): Scene => ({ key, title, surface: 'app', view, props }) as Scene;

const inAdmin = <N extends keyof typeof admin>(
  key: string,
  title: string,
  view: N,
  props: PropsOf<(typeof admin)[N]>,
): Scene => ({ key, title, surface: 'admin', view, props }) as Scene;

/** A password long enough, and found in leaks. */
const leaked = 'password1234';

const signUp = {
  step: 'form',
  ...newcomer,
  password: leaked,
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
} as const;
const reset = {
  step: 'code',
  email,
  code: '481920',
  password: leaked,
  minLength,
  onEmail: tap,
  onCode: tap,
  onPassword: tap,
  onSend: tap,
  onSave: tap,
  onSignIn: tap,
} as const;
const adminReset = {
  product: 'Playground',
  env: 'development',
  step: 'code',
  email: operatorEmail,
  code: '481920',
  password: leaked,
  minLength,
  onSend: tap,
  onSave: tap,
  onSignIn: tap,
} as const;

export const leakScenes: Scene[] = [
  inApp('leak-signup-refuse', 'Sign-up · password in leaks, refused', 'SignUpView', {
    ...signUp,
    leak: 'refuse',
  }),
  inApp('leak-signup-warn', 'Sign-up · password in leaks, a warning', 'SignUpView', {
    ...signUp,
    leak: 'warn',
  }),
  inApp('leak-reset-refuse', 'Forgot password · in leaks, refused', 'ForgotPasswordView', {
    ...reset,
    leak: 'refuse',
  }),
  inApp('leak-reset-warn', 'Forgot password · in leaks, a warning', 'ForgotPasswordView', {
    ...reset,
    leak: 'warn',
  }),
  inAdmin(
    'leak-admin-reset-refuse',
    'Console · new password in leaks, refused',
    'ForgotPasswordView',
    {
      ...adminReset,
      leak: 'refuse',
    },
  ),
  inAdmin(
    'leak-admin-reset-warn',
    'Console · new password in leaks, a warning',
    'ForgotPasswordView',
    {
      ...adminReset,
      leak: 'warn',
    },
  ),
];
