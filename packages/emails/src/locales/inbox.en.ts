/** Inbox emails (a page to the Owners, the reply to a report; v0.6): the English source. */
export default {
  'emails.flagPage.subject':
    'Safety flag {displayId}: {severity, select, high {high} medium {medium} other {low}} severity',
  'emails.flagPage.subjectAgain': 'Still open: safety flag {displayId}',
  'emails.flagPage.intro':
    'Safety flag {displayId} was raised in {product}, with {severity, select, high {high} medium {medium} other {low}} severity. Please look at it now.',
  'emails.flagPage.introAgain':
    'Safety flag {displayId} is still open. Nobody has opened, assigned or decided it in {minutes, plural, one {# minute} other {# minutes}}.',
  'emails.flagPage.open': 'Open it in the admin console: {link}',
  'emails.flagPage.noDetails':
    'This email holds no details on purpose. They stay in the admin console.',
  'emails.reportReply.subject': 'A reply to your report in {product}',
  'emails.reportReply.subjectProfile': 'A reply to {name}’s report in {product}',
  'emails.reportReply.intro': 'Thank you for reporting a problem in {product}. Here is our reply:',
  'emails.reportReply.introProfile':
    '{name} reported a problem in {product} from a shared device. Here is our reply:',
  'emails.reportReply.again': 'If something else goes wrong, report it from the app again.',
} satisfies Record<string, string>;
