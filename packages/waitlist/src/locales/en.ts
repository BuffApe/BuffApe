/** The waitlist extension's server strings: the English source. Spanish is in `es.json`. */
export default {
  // The action, as the rules screen and a waiting call name it, and what running it changes
  'waitlist.actions.invite_next': 'Invite the next people on the waitlist',
  'waitlist.effects.invite':
    '{count, plural, one {Invites the next person on the waitlist and emails them.} other {Invites the next # people on the waitlist and emails each of them.}}',
  'waitlist.undo.invite': 'It can’t be undone: the invitations are emailed.',
  // The emails
  'waitlist.emails.joined.subject': 'You’re on the {product} waitlist',
  'waitlist.emails.joined.intro': 'Thanks for joining the waitlist for {product}.',
  'waitlist.emails.joined.open':
    'Open this link to confirm your address and see your place. It has your referral link too: each friend who joins with it moves you up. {link}',
  'waitlist.emails.joined.notYou':
    'If you didn’t ask to join, ignore this email: until the link is opened, you hold no place.',
  'waitlist.emails.invited.subject': 'Your invitation to {product}',
  'waitlist.emails.invited.intro': 'Your turn has come: you’re invited to {product}.',
  'waitlist.emails.invited.open': 'Sign up with this email address here: {link}',
} satisfies Record<string, string>;
