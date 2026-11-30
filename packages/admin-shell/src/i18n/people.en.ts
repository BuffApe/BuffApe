/**
 * Admin › People strings: accounts and managed profiles. The English source; Spanish is in
 * `people.es.json`. Products relabel any of them in their own catalog (a tutoring app: accounts are
 * households), and name their own account kinds and member roles as `admin.people.kinds.<kind>`
 * and `admin.people.memberRoles.<role>`.
 */
export default {
  // Rail
  'admin.rail.people': 'People',
  'admin.rail.accounts': 'Accounts',
  'admin.rail.profiles': 'Profiles',

  // Shared words
  'admin.people.search': 'Search',
  'admin.people.details': 'Details',
  // Someone a record names who is no longer in the account or the console
  'admin.people.gone': 'No longer here',
  'admin.people.test': 'Test',
  'admin.people.primary': 'Primary',
  'admin.people.notSet': 'Not set',
  'admin.people.field.displayId': 'ID',
  'admin.people.field.kind': 'Kind',
  'admin.people.field.created': 'Created',
  'admin.people.field.members': 'Members',
  'admin.people.field.name': 'Name',
  'admin.people.field.email': 'Email',
  'admin.people.field.role': 'Role',
  'admin.people.field.language': 'Language',
  'admin.people.field.timeZone': 'Time zone',
  'admin.people.field.account': 'Account',
  'admin.people.kinds.default': 'Standard',
  'admin.people.memberRoles.owner': 'Owner',

  // Accounts
  'admin.people.accounts.sub':
    'Find an account by its ID, or by a member’s name or email. Part of one is enough.',
  'admin.people.accounts.searchLabel': 'Find an account',
  'admin.people.accounts.searchField': 'ID, name or email',
  'admin.people.accounts.listLabel': 'Accounts',
  'admin.people.accounts.empty': 'No accounts yet.',
  'admin.people.accounts.emptySearch': 'No account matches “{q}”.',
  'admin.people.accounts.back': 'All accounts',
  'admin.people.accounts.tabs': 'About this account',
  'admin.people.accounts.members': 'Members',
  'admin.people.accounts.membersLabel': 'Members of this account',
  'admin.people.accounts.noMembers': 'This account has no members.',
  'admin.people.accounts.profiles': 'Profiles',
  'admin.people.accounts.noProfiles': 'This account has no profiles.',
  'admin.people.accounts.inbox': 'Open inbox items',
  'admin.people.accounts.inboxLabel': 'Open inbox items about this account',
  'admin.people.accounts.noInbox': 'Nothing is waiting on this account.',

  // Profiles
  'admin.people.profiles.sub':
    'Find a managed profile by name or ID. Test profiles are made up and belong to no account.',
  'admin.people.profiles.searchLabel': 'Find a profile',
  'admin.people.profiles.searchField': 'Name or ID',
  'admin.people.profiles.filter': 'Show',
  'admin.people.profiles.filterAll': 'All profiles',
  'admin.people.profiles.filterOnly': 'Test profiles only',
  'admin.people.profiles.filterExclude': 'Without test profiles',
  'admin.people.profiles.listLabel': 'Profiles',
  'admin.people.profiles.empty': 'No profiles yet.',
  'admin.people.profiles.emptyFiltered': 'No profile matches.',
  'admin.people.profiles.back': 'All profiles',
  'admin.people.profiles.tabs': 'About this profile',
  'admin.people.profiles.settings': 'Settings',
  'admin.people.profiles.noSettings': 'No settings saved.',
  'admin.people.profiles.noAccount': 'None (test profile)',
  'admin.people.profiles.openAccount': 'Open account',

  // New test profile
  'admin.people.newTest.action': 'New test profile',
  'admin.people.newTest.title': 'New test profile',
  'admin.people.newTest.help':
    'A test profile belongs to no account. Use a made-up name and synthetic data, never a real person’s.',
  'admin.people.newTest.name': 'Name',
  'admin.people.newTest.create': 'Create test profile',
  'admin.people.newTest.confirm.title': 'Create the test profile “{name}”',
  'admin.people.newTest.confirm.change': 'A test profile named “{name}” is added to Profiles.',
  'admin.people.newTest.confirm.noAccount': 'It belongs to no account and is marked Test.',
  'admin.people.newTest.confirm.undo':
    'Test profiles can’t be deleted yet. Filter them out of the list with “Without test profiles”.',
  'admin.people.newTest.confirm.done': 'Test profile created.',
  // Safe actions (v0.6): resend the email check, pause and resume a profile
  'admin.people.email.unconfirmed': 'Not confirmed',
  'admin.people.email.resend': 'Resend the email check',
  'admin.people.field.access': 'Access',
  'admin.people.profiles.active': 'Active',
  'admin.people.profiles.pausedSince': 'Paused since {date}',
  'admin.people.profiles.pause': 'Pause',
  'admin.people.profiles.resume': 'Resume',
  'admin.people.confirm.resendTitle': 'Resend the email check to {name}?',
  'admin.people.confirm.resendSends': '{email} gets a new 6-digit code to confirm the address.',
  'admin.people.confirm.resendOld': 'An earlier code stops working.',
  'admin.people.confirm.resendUndo': 'Nothing to undo: a code nobody uses simply expires.',
  'admin.people.confirm.resendDone': 'Email check sent to {email}.',
  'admin.people.confirm.pauseTitle': 'Pause {name}?',
  'admin.people.confirm.pauseRefused':
    'No device can use {name} until you resume it: the app says it’s paused.',
  'admin.people.confirm.pauseLive': 'No new live session starts for {name}.',
  'admin.people.confirm.pauseKept': 'Nothing is deleted: its settings and history stay.',
  'admin.people.confirm.pauseUndo': 'Resume {name} at any time.',
  'admin.people.confirm.pauseDone': '{name} is paused.',
  'admin.people.confirm.resumeTitle': 'Resume {name}?',
  'admin.people.confirm.resumeUse': 'The account’s devices can use {name} again.',
  'admin.people.confirm.resumeUndo': 'Pause {name} again at any time.',
  'admin.people.confirm.resumeDone': '{name} can be used again.',
} satisfies Record<string, string>;
