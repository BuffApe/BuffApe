/** Automation strings: the English source. */
export default {
  'automation.actions.set_dial': 'Choose how an action runs',
  'automation.actions.approve_draft': 'Approve a waiting draft',
  'automation.actions.reject_draft': 'Decline a waiting draft',
  'automation.notifications.weeklySummary': 'The weekly summary',
  'automation.switches.automation.draft_conversation':
    "Drafts the business's next conversation reply from its support playbook, in the contact's language, for a person to edit and send.",
  'automation.switches.support.draft_reply':
    "Drafts the reply to a report in Support from the product's support playbook, in the reporter's language. It waits in AI drafts for a person to edit and send.",
  'automation.switches.ops.weekly_summary':
    "Writes the weekly summary for the Owner from last week's numbers, a page per Owner language. With the purpose off, the summary is the numbers alone.",
} satisfies Record<string, string>;
