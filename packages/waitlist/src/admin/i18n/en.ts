/** The waitlist extension's console strings: the English source. Spanish is in `es.json`. */
export default {
  'waitlist.admin.rail': 'Waitlist',
  'waitlist.admin.title': 'Waitlist',
  'waitlist.admin.inviteTitle': 'Invite the next people',
  'waitlist.admin.waiting': 'Waiting',
  'waitlist.admin.unconfirmed': 'Not confirmed',
  'waitlist.admin.invited': 'Invited',
  'waitlist.admin.count': 'How many',
  'waitlist.admin.countHelp':
    'The next people in order: most referrals first, then who joined first. Each gets an email.',
  'waitlist.admin.invite':
    '{count, plural, =0 {Invite} one {Invite # person} other {Invite # people}}',
  'waitlist.admin.invitedNow':
    '{count, plural, one {# person invited. Their invitation is on its way.} other {# people invited. Their invitations are on their way.}}',
  'waitlist.admin.sources': 'Sign-ups by source',
  'waitlist.admin.direct': 'Direct',
  'waitlist.admin.listLabel': 'People on the waitlist',
  'waitlist.admin.cols.source': 'Source',
  'waitlist.admin.cols.joined': 'Joined',
  'waitlist.admin.cols.invited': 'Invited',
  'waitlist.admin.cols.email': 'Email',
  'waitlist.admin.cols.referrals': 'Referrals',
  'waitlist.admin.cols.joinedAt': 'Joined on',
  'waitlist.admin.cols.status': 'Status',
  'waitlist.admin.empty': 'Nobody has joined yet.',
  'waitlist.admin.confirmChange':
    '{count, plural, one {Marks the next person on the list invited and emails them an invitation.} other {Marks the next # people on the list invited and emails each an invitation.}}',
  'waitlist.admin.confirmUndo': 'It can’t be undone: the invitations are emailed.',
} satisfies Record<string, string>;
