/** The waitlist extension's app strings: the English source. Spanish is in `es.json`. */
export default {
  // The launch page
  'waitlist.app.launch.title': 'Join the waitlist for {product}',
  'waitlist.app.launch.intro':
    'Be among the first in. When your turn comes, we email you an invitation.',
  'waitlist.app.launch.referred':
    'A friend shared their link with you. Joining with it moves them up.',
  'waitlist.app.launch.email': 'Your email address',
  'waitlist.app.launch.help': 'We email you a link to confirm it and see your place.',
  'waitlist.app.launch.honeypot': 'Leave this empty',
  'waitlist.app.launch.join': 'Join the waitlist',
  'waitlist.app.launch.joinedTitle': 'Check your email',
  'waitlist.app.launch.joined':
    'We sent you a link. Open it to confirm your address and see your place on the list.',
  // The status page, from the emailed link
  'waitlist.app.status.title': 'You’re on the list',
  'waitlist.app.status.place': 'Number {place, number}',
  'waitlist.app.status.waiting':
    '{waiting, plural, one {# person waiting} other {# people waiting}}',
  'waitlist.app.status.referrals':
    '{count, plural, =0 {No friends have joined with your link yet.} one {One friend joined with your link.} other {# friends joined with your link.}}',
  'waitlist.app.status.linkLabel': 'Your referral link',
  'waitlist.app.status.rule':
    'Each friend who joins with your link and confirms their email moves you ahead of everyone with fewer referrals.',
  'waitlist.app.status.copy': 'Copy link',
  'waitlist.app.status.copied': 'Copied',
  'waitlist.app.status.invitedTitle': 'You’re invited',
  'waitlist.app.status.invited':
    'Your turn has come. Check your email for your invitation to {product}.',
  'waitlist.app.status.leave': 'Leave the waitlist',
  'waitlist.app.status.left': 'You left the waitlist. Your email address is deleted.',
} satisfies Record<string, string>;
