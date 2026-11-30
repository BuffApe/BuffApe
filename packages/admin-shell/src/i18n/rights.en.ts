/**
 * Rights strings: who can do what in an account (W9), approved (BC-D29) and wired.
 * The English source; Spanish is in `rights.es.json`.
 */
export default {
  'admin.rights.title': 'Who can do what',
  'admin.rights.sub':
    'A role is a set of actions, and Owner holds every one. Give each person a role, and single rights on the whole account or on one part of it.',
  'admin.rights.tabs.people': 'People',
  'admin.rights.tabs.roles': 'Roles',
  'admin.rights.cols.person': 'Person',
  'admin.rights.cols.role': 'Role',
  'admin.rights.cols.also': 'Can also',
  'admin.rights.cols.gives': 'Gives',
  'admin.rights.cols.people': 'People',
  'admin.rights.cols.change': 'Change',
  'admin.rights.you': 'You',
  'admin.rights.noRole': 'No account role',
  'admin.rights.onlyRole': 'Nothing besides their role',
  'admin.rights.noPeople': 'Nobody is in this account yet.',
  'admin.rights.change': 'Change',
  'admin.rights.changeNamed': 'Change the rights of {name}',
  'admin.rights.edit': 'Edit',
  'admin.rights.editNamed': 'Edit the role {role}',
  'admin.rights.newRole': 'New role',
  'admin.rights.ownerFixed': 'Can’t be changed',
  'admin.rights.kind.preset': 'Preset',
  'admin.rights.kind.changed': 'Changed here',
  'admin.rights.kind.own': 'This account’s own',
  'admin.rights.alone.title': 'You hold every right',
  'admin.rights.alone.body':
    'You’re the only person in this account, so everything in it is yours to do. Roles and rights matter once you invite someone.',
  'admin.rights.everyRight': 'Every right',
  'admin.rights.actionsOf':
    '{count, plural, one {# of {total, number} actions} other {# of {total, number} actions}}',
  'admin.rights.asRole': 'Everything {role} can do',
  'admin.rights.wholeAccount': 'The whole account',
  'admin.rights.rightOn': '{gives} · {where}',
  'admin.rights.remove': 'Remove',
  'admin.rights.removeNamed': 'Remove {right}',

  // One person's rights
  'admin.rights.person.title': 'Rights of {name}',
  'admin.rights.person.role': 'Role on the whole account',
  'admin.rights.person.also': 'Can also',
  'admin.rights.person.alsoHelp':
    'Single rights besides their role: an action or a role, on the whole account or on one part of it.',
  'admin.rights.person.save': 'Save rights',
  'admin.rights.add.start': 'Give a right',
  'admin.rights.add.gives': 'Right',
  'admin.rights.add.where': 'Where',
  'admin.rights.add.confirm': 'Add',

  // One role
  'admin.rights.role.title': 'Role: {role}',
  'admin.rights.role.name': 'Name',
  'admin.rights.role.nameHelp': 'Lower-case letters, digits and underscores, e.g. reviewer.',
  'admin.rights.role.changedHere':
    'Changed for this account. Reset it to give what the product gives again.',
  'admin.rights.role.held':
    '{count, plural, one {# person holds this role. Give them another before you remove it.} other {# people hold this role. Give them another before you remove it.}}',
  'admin.rights.role.reset': 'Reset',
  'admin.rights.role.remove': 'Remove role',
  'admin.rights.role.save': 'Save role',

  // Asked before a person's rights change
  'admin.rights.ask.title': 'Change the rights of {name}?',
  'admin.rights.ask.role': 'Role on the whole account: {role}.',
  'admin.rights.ask.right': 'Can also: {right}.',
  'admin.rights.ask.ok': 'Change rights',
  'admin.rights.ask.undo': 'Change them back here. It takes effect at once, on every door.',

  // Asked before a role's actions change, or before it is reset or removed
  'admin.rights.askRole.title': 'Save the role {role}?',
  'admin.rights.askRole.gives': 'It gives: {action}.',
  'admin.rights.askRole.none': 'It gives no actions.',
  'admin.rights.askRole.undo': 'Change it again here. It takes effect at once, on every door.',
  'admin.rights.askReset.title': 'Reset {role}?',
  'admin.rights.askReset.change': 'It gives what the product gives again, in this account.',
  'admin.rights.askRemove.title': 'Remove the role {role}?',
  'admin.rights.askRemove.change': 'It goes from this account.',
  'admin.rights.askRemove.undo': 'Make it again as a new role.',

  // Roles and areas by key (`admin.rights.roles.<role>`, `admin.rights.groups.<package>`): a
  // product names its presets and its packages' areas in its own catalog; a key without one shows
  // as it is (a role of the account's own is named by its key).
  'admin.rights.roles.owner': 'Owner',
  'admin.rights.groups.identity': 'People',
} satisfies Record<string, string>;
