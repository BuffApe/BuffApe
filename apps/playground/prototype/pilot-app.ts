// The app, sign-in and People scenes of v0.6 (version P3, "App, sign-in and People"), with the
// made-up data in `data/pilot-app.ts`: forgot password in the app and in the console's sign-in,
// "Report a problem" (over Settings, where the app offers it), the maintenance notice, a paused
// profile, and People's safe actions (resend the email check; pause and resume a profile), each
// asked first. Removing a device asks as v0.5's Devices tab does (`account-devices-remove-asking`).
// Added to the prototype in `scenes.ts`.
import type { Flow, Frame, SceneInput } from '@buffcore/config';
import type * as admin from '../admin/src/prototype/views.ts';
import type * as app from '../app/src/prototype/views.ts';
import { languages } from './data/member.ts';
import {
  account,
  backBy,
  categories,
  email,
  minLength,
  operatorEmail,
  pausedAt,
  productCategories,
  profile,
  reportText,
  unconfirmed,
} from './data/pilot-app.ts';

type Views = { app: typeof app; admin: typeof admin };
type Scene = SceneInput<Views>;
type PropsOf<V> = V extends (props: infer P) => unknown ? P : never;

/** Taps do nothing in a scene. */
const tap = () => {};

/** An app scene, its props checked against its view. */
const inApp = <N extends keyof typeof app>(
  key: string,
  title: string,
  view: N,
  props: PropsOf<(typeof app)[N]>,
  frame?: Frame,
): Scene => ({ key, title, surface: 'app', view, props, ...(frame ? { frame } : {}) }) as Scene;

/** A console scene, its props checked against its view. */
const inAdmin = <N extends keyof typeof admin>(
  key: string,
  title: string,
  view: N,
  props: PropsOf<(typeof admin)[N]>,
): Scene => ({ key, title, surface: 'admin', view, props }) as Scene;

const signIn = {
  step: 'password',
  email,
  password: '',
  code: '',
  onEmail: tap,
  onPassword: tap,
  onCode: tap,
  onSubmit: tap,
  onResend: tap,
  onBack: tap,
  onForgotPassword: tap,
} as const;

const forgot = {
  step: 'email',
  email,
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
const forgotCode = {
  ...forgot,
  step: 'code',
  code: '481920',
  password: 'correct-horse-7',
} as const;

const settings = {
  languages,
  locale: 'en',
  onLocale: tap,
  mode: 'system',
  onMode: tap,
  email,
  onSignOut: tap,
  onBack: tap,
  onReport: tap,
} as const;
const report = {
  settings,
  categories,
  category: 'problem',
  onCategory: tap,
  text: reportText,
  onText: tap,
  onSend: tap,
  onClose: tap,
};
const maintenance = { backBy, onRetry: tap };

const product = { product: 'Playground', env: 'development' } as const;
const adminSignIn = {
  ...product,
  step: 'password',
  onSignIn: tap,
  onVerify: tap,
  onBack: tap,
} as const;
const adminForgot = {
  ...product,
  step: 'email',
  minLength,
  onSend: tap,
  onSave: tap,
  onSignIn: tap,
} as const;
const adminCode = { ...adminForgot, step: 'code', email: operatorEmail } as const;

const appScenes: Scene[] = [
  // Forgot password, in the app
  inApp('password-sign-in', 'Sign-in · with “Forgot your password?”', 'SignInView', signIn),
  inApp('password-email', 'Forgot password · ask for a code', 'ForgotPasswordView', forgot),
  inApp('password-too-many', 'Forgot password · too many codes', 'ForgotPasswordView', {
    ...forgot,
    error: 'tooMany',
  }),
  inApp(
    'password-code',
    'Forgot password · code and new password',
    'ForgotPasswordView',
    forgotCode,
  ),
  inApp('password-wrong', 'Forgot password · the code didn’t work', 'ForgotPasswordView', {
    ...forgotCode,
    error: 'wrongCode',
  }),
  inApp('password-short', 'Forgot password · too short', 'ForgotPasswordView', {
    ...forgotCode,
    password: 'horse',
    error: 'tooShort',
  }),
  inApp('password-done', 'Forgot password · changed', 'ForgotPasswordView', {
    ...forgot,
    step: 'done',
  }),

  // Report a problem
  inApp('report-settings', 'Settings · with “Report a problem”', 'SettingsView', settings),
  inApp('report-problem', 'Report a problem · BuffCore’s one category', 'ReportOnSettings', report),
  inApp('report-categories', 'Report a problem · the product’s categories', 'ReportOnSettings', {
    ...report,
    categories: productCategories,
    category: 'felt_wrong',
    text: '',
  }),
  inApp('report-sending', 'Report a problem · sending', 'ReportOnSettings', {
    ...report,
    busy: true,
  }),
  inApp('report-too-many', 'Report a problem · five this hour', 'ReportOnSettings', {
    ...report,
    error: 'tooMany',
  }),
  inApp('report-failed', 'Report a problem · it didn’t send', 'ReportOnSettings', {
    ...report,
    error: 'failed',
  }),
  inApp('report-sent', 'Report a problem · thanks', 'ReportOnSettings', { ...report, sent: true }),
  inApp('report-tablet', 'Report a problem · tablet', 'ReportOnSettings', report, 'tablet'),

  // Notices
  inApp('maintenance', 'Maintenance · back by a time', 'MaintenanceView', maintenance),
  inApp('maintenance-soon', 'Maintenance · no time given', 'MaintenanceView', {
    ...maintenance,
    backBy: null,
  }),
  inApp('maintenance-tablet', 'Maintenance · tablet', 'MaintenanceView', maintenance, 'tablet'),
  inApp('paused', 'A paused profile', 'PausedView', { name: profile.displayName, onOther: tap }),
];

const adminScenes: Scene[] = [
  // Forgot password, in the console's sign-in
  inAdmin(
    'admin-password-sign-in',
    'Console sign-in · with “Forgot your password?”',
    'SignInView',
    {
      ...adminSignIn,
      onForgot: tap,
    },
  ),
  inAdmin('admin-password-email', 'Console · forgot password', 'ForgotPasswordView', adminForgot),
  inAdmin(
    'admin-password-code',
    'Console · forgot password, a new code sent',
    'ForgotPasswordView',
    {
      ...adminCode,
      resent: true,
    },
  ),
  inAdmin('admin-password-wrong', 'Console · forgot password, wrong code', 'ForgotPasswordView', {
    ...adminCode,
    error: 'wrongCode',
  }),
  inAdmin('admin-password-leaked', 'Console · forgot password, in leaks', 'ForgotPasswordView', {
    ...adminCode,
    error: 'tooCommon',
  }),
  inAdmin('admin-password-done', 'Console · password changed', 'ForgotPasswordView', {
    ...adminForgot,
    step: 'done',
  }),

  // People's safe actions
  inAdmin(
    'people-account-unconfirmed',
    'People › Account · an unconfirmed address',
    'AccountScene',
    {
      account,
      unconfirmed,
    },
  ),
  inAdmin('people-account-resend', 'People › Account · resending asks first', 'AccountScene', {
    account,
    unconfirmed,
    resending: 'usr-luis',
  }),
  inAdmin('people-profile-active', 'People › Profile · active, with Pause', 'ProfileScene', {
    profile,
    pausedAt: null,
  }),
  inAdmin('people-profile-pause', 'People › Profile · pausing asks first', 'ProfileScene', {
    profile,
    pausedAt: null,
    asking: 'pause',
  }),
  inAdmin('people-profile-paused', 'People › Profile · paused, with Resume', 'ProfileScene', {
    profile,
    pausedAt,
  }),
  inAdmin('people-profile-resume', 'People › Profile · resuming asks first', 'ProfileScene', {
    profile,
    pausedAt,
    asking: 'resume',
  }),
];

export const pilotAppScenes: Scene[] = [...appScenes, ...adminScenes];

export const pilotAppFlows: Flow[] = [
  {
    key: 'password-reset',
    title: 'Forgot password, in the app',
    steps: [
      { scene: 'password-sign-in', caption: 'Sign-in offers “Forgot your password?”.' },
      { scene: 'password-email', caption: 'The answer never says if the email has an account.' },
      { scene: 'password-code', caption: 'The emailed code and a new password.' },
      { scene: 'password-done', caption: 'Changed: every session ended, sign in again.' },
    ],
  },
  {
    key: 'admin-password-reset',
    title: 'Forgot password, in the console',
    steps: [
      { scene: 'admin-password-sign-in', caption: 'The console’s sign-in offers it too.' },
      { scene: 'admin-password-email', caption: 'The email first.' },
      { scene: 'admin-password-code', caption: 'The code and a new password.' },
      { scene: 'admin-password-done', caption: 'The authenticator is still needed to sign in.' },
    ],
  },
  {
    key: 'report-problem',
    title: 'Report a problem',
    steps: [
      { scene: 'report-settings', caption: 'Settings offers “Report a problem”.' },
      { scene: 'report-problem', caption: 'What happened, in the person’s words.' },
      { scene: 'report-sent', caption: 'Thanks: it waits in Support, or in Safety by category.' },
    ],
  },
  {
    key: 'people-safe-actions',
    title: 'People’s safe actions',
    steps: [
      { scene: 'people-account-unconfirmed', caption: 'Luis hasn’t confirmed his address.' },
      { scene: 'people-account-resend', caption: 'Resending the check asks first.' },
      { scene: 'people-profile-pause', caption: 'Pausing a profile says what stops.' },
      { scene: 'people-profile-paused', caption: 'Paused since a date, with Resume.' },
      { scene: 'paused', caption: 'On a device, the profile says it’s paused.' },
      { scene: 'people-profile-resume', caption: 'Resuming asks first too.' },
      { scene: 'account-devices-remove-asking', caption: 'Removing a device asks as in v0.5.' },
    ],
  },
];
