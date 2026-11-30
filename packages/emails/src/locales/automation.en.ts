/** Automation emails (the weekly summary, v0.6): the English source. */
export default {
  'emails.weeklySummary.subject': 'Your week in {product}: {from} to {to}',
  'emails.weeklySummary.intro': 'Here is last week in {product}, {from} to {to}.',
  'emails.weeklySummary.numbersOnly': 'This week, the numbers alone: no summary was written.',
  'emails.weeklySummary.activeUsers': 'Active people: {count, number}',
  'emails.weeklySummary.sessions': 'Live sessions: {count, number}',
  'emails.weeklySummary.reports': 'Reports: {count, number}',
  'emails.weeklySummary.flags': 'Flags raised: {count, number} ({high, number} high)',
  'emails.weeklySummary.waiting': 'Waiting in the inbox: {count, number}',
  'emails.weeklySummary.aiCost': 'AI cost: {amount}',
  'emails.weeklySummary.newErrors': 'New kinds of error: {count, number}',
  'emails.weeklySummary.backups':
    'Backups and restore tests: {ok, number} worked, {failed, number} failed',
  'emails.weeklySummary.drafts':
    'AI drafts: {approved, number} approved, {edited, number} edited, {rejected, number} rejected',
  'emails.weeklySummary.open': 'Open the Overview: {link}',
} satisfies Record<string, string>;
