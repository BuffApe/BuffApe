/**
 * "Report a problem" strings: the sheet, its categories and its confirmation (v0.6). The English
 * source; Spanish is in `reports.es.json`. A product names its own categories as
 * `shell.reports.category.<key>` in its catalogs; BuffCore's one category is `problem`.
 */
export default {
  'shell.reports.open': 'Report a problem',
  'shell.reports.openSub': 'Tell us when something goes wrong.',
  'shell.reports.title': 'Report a problem',
  'shell.reports.intro': 'Tell us what happened. Someone on our team reads every report.',
  'shell.reports.category': 'What is it about?',
  'shell.reports.category.problem': "Something isn't working",
  'shell.reports.text': 'What happened?',
  'shell.reports.textHelp': 'Up to {max, plural, other {# characters}}.',
  'shell.reports.send': 'Send',
  'shell.reports.cancel': 'Cancel',
  'shell.reports.sentTitle': 'Thank you',
  'shell.reports.sent': 'We got your report, and someone on our team will look at it.',
  'shell.reports.done': 'Done',
  'shell.reports.tooMany':
    "You've already sent {max, plural, one {# report} other {# reports}} this hour. Please try again later.",
  'shell.reports.failed': "Your report didn't send. Check your connection and try again.",
} satisfies Record<string, string>;
