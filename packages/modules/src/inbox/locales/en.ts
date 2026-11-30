/** Inbox strings: the English source. */
export default {
  'inbox.errors.assigneeInvalid':
    "That person isn't an active operator, so they can't be assigned.",
  'inbox.errors.reportClosed': 'Someone already closed this report. Open it again to see how.',
  'inbox.errors.tooManyReports':
    "You've already sent {max, plural, one {# report} other {# reports}} this hour. Please try again later.",
  'inbox.errors.reporterUnreachable':
    'Nobody who would get this reply can be emailed any more. Close the report without a reply.',
  'inbox.reports.subject': 'Report: {category}',
  'inbox.actions.assign_item': 'Assign an inbox item',
  'inbox.actions.close_report': 'Close a report without a reply',
  'inbox.actions.reply_to_report': 'Reply to a report',
  'inbox.reply.toMember': 'Emails the reply, in {language}, to the member who sent the report.',
  'inbox.reply.toMembers':
    'Emails the reply, in {language}, to the members of the account whose profile sent the report, naming the profile.',
  'inbox.reply.closes': 'Closes report {displayId}.',
  'inbox.notifications.reply': 'Replies to your reports',
} satisfies Record<string, string>;
