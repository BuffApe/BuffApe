/**
 * Notices that stop the app: maintenance, with its "back by" time, and a paused profile (v0.6).
 * The English source; Spanish is in `notices.es.json`. The maintenance sentences are the API's own
 * (`ops.errors.maintenance`, `ops.errors.maintenanceUntil`).
 */
export default {
  'shell.notices.maintenance.title': 'Back soon',
  'shell.notices.maintenance.heading': "We're doing some maintenance",
  'shell.notices.maintenance.soon': 'Please try again soon.',
  'shell.notices.maintenance.backBy': "We'll be back by {backBy}.",
  'shell.notices.maintenance.checks': 'The app opens again by itself as soon as it is ready.',
  'shell.notices.maintenance.retry': 'Try again',
  'shell.notices.paused.title': 'Paused',
  'shell.notices.paused.heading': '{name} is paused for now',
  'shell.notices.paused.body':
    'Someone on your account paused this profile. Ask them to turn it back on.',
  'shell.notices.paused.other': 'Choose another profile',
  'shell.notices.staff.title': 'Staff account',
  'shell.notices.staff.heading': "You're signed in as staff",
  'shell.notices.staff.body':
    "{email} is a staff account for the admin console, not a member's account. Sign out, then sign in as a member to use the app.",
  'shell.notices.staff.signOut': 'Sign out',
  'shell.notices.staff.console': 'Open the console',
} satisfies Record<string, string>;
