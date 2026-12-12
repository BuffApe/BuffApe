/**
 * Inbox strings: the list, an item, and set review. The English source; Spanish is in
 * `inbox.es.json`. Products name their own inbox kinds as `admin.inbox.kinds.<kind>` and how an
 * item ended as `admin.inbox.resolutions.<how>`; a kind shows as it is when no name is given.
 */
export default {
  // Rail
  'admin.rail.inbox': 'Inbox',
  'admin.rail.reviews': 'Reviews',
  'admin.rail.safety': 'Safety',
  'admin.rail.support': 'Support',
  'admin.rail.aiDrafts': 'AI drafts',
  'admin.rail.alerts': 'Alerts',

  // The list
  'admin.inbox.sub': 'Everything that needs a person. Open an item to deal with it.',
  'admin.inbox.byStatus': 'Items by status',
  'admin.inbox.listLabel': 'Inbox items',
  'admin.inbox.status.open': 'Open',
  'admin.inbox.status.resolved': 'Resolved',
  'admin.inbox.kind': 'Kind',
  'admin.inbox.kindAll': 'All kinds',
  'admin.inbox.kinds.set_review': 'Set review',
  'admin.inbox.kinds.publish_request': 'Request to publish',
  'admin.inbox.resolutions.published': 'published',
  'admin.inbox.resolutions.sent_back': 'sent back',
  'admin.inbox.priority.high': 'High',
  'admin.inbox.cols.subject': 'Item',
  'admin.inbox.cols.kind': 'Kind',
  'admin.inbox.cols.status': 'Status',
  'admin.inbox.cols.assignee': 'Assigned to',
  'admin.inbox.cols.created': 'Created',
  'admin.inbox.empty.open': 'Nothing waiting',
  'admin.inbox.empty.resolved': 'Nothing has been resolved yet.',
  'admin.inbox.empty.filtered': 'No item matches.',

  // One item
  'admin.inbox.back': 'All items',
  'admin.inbox.detail': 'Details',
  'admin.inbox.field.displayId': 'ID',
  'admin.inbox.field.kind': 'Kind',
  'admin.inbox.field.status': 'Status',
  'admin.inbox.field.priority': 'Priority',
  'admin.inbox.field.created': 'Created',
  'admin.inbox.field.resolved': 'Resolved',
  'admin.inbox.field.about': 'About',
  'admin.inbox.field.language': 'Language',
  'admin.inbox.resolvedAs': '{date} ({how})',

  // Who has it
  'admin.inbox.assignee.nobody': 'Unassigned',
  'admin.inbox.assignee.you': 'You',
  'admin.inbox.assignee.someone': 'Someone else',
  'admin.inbox.assignee.label': 'Assigned to: {name}',
  'admin.inbox.assign.action': 'Assign to me',
  'admin.inbox.assign.title': 'Assign {id} to you',
  'admin.inbox.assign.change': '{id} is assigned to you.',
  'admin.inbox.assign.changeTakeOver': '{id} moves to you from {from}.',
  'admin.inbox.assign.undo': 'Unassign it, or let someone else take it.',
  'admin.inbox.assign.ok': 'Assign to me',
  'admin.inbox.assign.done': '{id} is assigned to you.',
  'admin.inbox.unassign.action': 'Unassign',
  'admin.inbox.unassign.title': 'Unassign {id}',
  'admin.inbox.unassign.change': '{id} is no longer assigned to anyone.',
  'admin.inbox.unassign.undo': 'Assign it again.',
  'admin.inbox.unassign.ok': 'Unassign',
  'admin.inbox.unassign.done': '{id} is unassigned.',

  // Set review
  'admin.inbox.set.sub':
    'Check each item against what is live. Approving publishes the whole set together; sending it back returns it to its author.',
  'admin.inbox.set.items': 'Items',
  'admin.inbox.set.createdBy': '{date} by {by}',
  'admin.inbox.set.published': 'Published',
  'admin.inbox.set.approvedBy': '{date}, approved by {by}',
  'admin.inbox.set.note': 'Reviewer’s note',
  'admin.inbox.set.state.drafting': 'Drafting',
  'admin.inbox.set.state.qa': 'Being checked',
  'admin.inbox.set.state.in_review': 'In review',
  'admin.inbox.set.state.published': 'Published',
  'admin.inbox.set.state.rolled_back': 'Rolled back',
  'admin.inbox.set.empty': 'This set has no items',
  'admin.inbox.set.emptyBody':
    'Every item was removed. Send the set back so its author can add drafts again.',
  'admin.inbox.set.goLive':
    '{count, plural, one {# item goes live together.} other {# items go live together.}}',
  'admin.inbox.set.liveSince': 'Live since {date}.',
  'admin.inbox.set.banner.drafting': 'Not waiting for review',
  'admin.inbox.set.banner.draftingBody':
    'This set was sent back or has not been submitted yet. It returns to the inbox when it is submitted again.',
  'admin.inbox.set.banner.published': 'Published',
  'admin.inbox.set.banner.publishedBody':
    'Everything in this set is live. You can roll it back while nothing newer has gone live.',
  'admin.inbox.set.banner.publishedSuperseded':
    'Something newer has gone live since, so this set can’t be rolled back.',
  'admin.inbox.set.banner.rolledBack': 'Rolled back',
  'admin.inbox.set.banner.rolledBackBody':
    'Each item went back to the version that was live before. Nothing from this set is live now.',

  // A version in the set
  'admin.inbox.itemName': '{kind} “{key}” ({language})',
  'admin.inbox.version.number': 'Version {version}',
  'admin.inbox.version.byHand': 'Edited by hand',
  'admin.inbox.version.live': 'Live now (version {version})',
  'admin.inbox.version.proposed': 'In this set (version {version})',
  'admin.inbox.version.alone.live': 'Live now',
  'admin.inbox.version.alone.new': 'New: nothing is live for this item yet',
  'admin.inbox.version.alone.content': 'Content',
  'admin.inbox.version.contentOf': 'Content of {key}, version {version}',

  // Remove an item from the set
  'admin.inbox.remove.action': 'Remove',
  'admin.inbox.remove.label': 'Remove {key} from the set',
  'admin.inbox.remove.title': 'Remove “{key}” from the set',
  'admin.inbox.remove.change': '{item} leaves “{title}”.',
  'admin.inbox.remove.kept': 'Its draft stays on the item. The rest of the set is unchanged.',
  'admin.inbox.remove.undo': 'Send the set back, then add the draft to it again.',
  'admin.inbox.remove.ok': 'Remove from set',
  'admin.inbox.remove.done': '“{key}” was removed from the set.',

  // Send the set back
  'admin.inbox.sendBack.action': 'Send back',
  'admin.inbox.sendBack.title': 'Send back for changes',
  'admin.inbox.sendBack.help':
    'Say what to change. The set returns to drafting with your note, and this review closes.',
  'admin.inbox.sendBack.note': 'Note',
  'admin.inbox.sendBack.confirmTitle': 'Send “{title}” back',
  'admin.inbox.sendBack.change': 'The set returns to drafting with your note: “{note}”',
  'admin.inbox.sendBack.closes':
    'This review closes. It comes back when the set is submitted again.',
  'admin.inbox.sendBack.undo':
    'It can’t be taken back, but the set can be submitted for review again.',
  'admin.inbox.sendBack.ok': 'Send back',
  'admin.inbox.sendBack.done': '“{title}” was sent back.',

  // Approve and publish
  'admin.inbox.publish.action': 'Approve and publish',
  'admin.inbox.publish.title': 'Approve and publish “{title}”',
  'admin.inbox.publish.count':
    '{count, plural, one {# item goes live together.} other {# items go live together.}}',
  'admin.inbox.publish.replaces': '{item}: version {version} replaces live version {live}.',
  'admin.inbox.publish.first': '{item}: version {version} goes live for the first time.',
  'admin.inbox.publish.more': '{count, plural, one {…and # more item.} other {…and # more items.}}',
  'admin.inbox.publish.reach': 'People using the app get these versions as soon as you approve.',
  'admin.inbox.publish.undo':
    'Roll the set back while it is still live: each item returns to the version that was live before. Once something newer goes live, the set can’t be rolled back.',
  'admin.inbox.publish.ok': 'Approve and publish',
  'admin.inbox.publish.done': '“{title}” is live.',

  // Roll back
  'admin.inbox.rollBack.action': 'Roll back',
  'admin.inbox.rollBack.title': 'Roll back “{title}”',
  'admin.inbox.rollBack.count':
    '{count, plural, one {# item goes back to what was live before.} other {# items go back to what was live before.}}',
  'admin.inbox.rollBack.change':
    'An item this set published for the first time has nothing live afterwards. The set is marked rolled back and can’t change again.',
  'admin.inbox.rollBack.undo':
    'A rolled-back set can’t be published again. To bring the changes back, make new drafts and publish them in a new set.',
  'admin.inbox.rollBack.ok': 'Roll back',
  'admin.inbox.rollBack.done': '“{title}” was rolled back.',
  // Safety, Support, AI drafts and Alerts (v0.6)
  'admin.inbox.tab.open': 'Open',
  'admin.inbox.tab.decided': 'Decided',
  'admin.inbox.tab.closed': 'Closed',
  'admin.inbox.tab.waiting': 'Waiting',
  'admin.inbox.tab.finished': 'Finished',
  'admin.inbox.cols.flag': 'Flag',
  'admin.inbox.cols.severity': 'Severity',
  'admin.inbox.cols.about': 'About',
  'admin.inbox.cols.raised': 'Raised',
  'admin.inbox.cols.decision': 'Decision',
  'admin.inbox.cols.category': 'Problem',
  'admin.inbox.cols.from': 'From',
  'admin.inbox.cols.received': 'Received',
  'admin.inbox.cols.reply': 'Reply',
  'admin.inbox.cols.action': 'Action',
  'admin.inbox.cols.askedBy': 'Asked by',
  'admin.inbox.cols.dial': 'Dial',
  'admin.inbox.cols.asked': 'Asked',
  'admin.inbox.cols.ended': 'Ended',
  'admin.inbox.cols.alert': 'Alert',
  'admin.inbox.cols.what': 'What it means',
  'admin.inbox.field.type': 'Type',
  'admin.inbox.severity.high': 'High',
  'admin.inbox.severity.medium': 'Medium',
  'admin.inbox.severity.low': 'Low',
  'admin.inbox.ended.resolved': 'Resolved',
  'admin.inbox.ended.not_a_concern': 'Not a concern',
  'admin.inbox.ended.approved': 'Approved',
  'admin.inbox.ended.edited': 'Sent with edits',
  'admin.inbox.ended.rejected': 'Rejected',
  'admin.inbox.ended.closed': 'Closed',
  'admin.inbox.ended.replied': 'Replied',
  'admin.inbox.about.both': '{account} · {profile}',
  'admin.inbox.about.nobody': 'No one in particular',

  'admin.inbox.safety.sub':
    'What the product flagged for a person to look at: highest severity first, then oldest.',
  'admin.inbox.safety.tabs': 'Flags by state',
  'admin.inbox.safety.listLabel': 'Flags',
  'admin.inbox.safety.empty': 'No flags waiting.',
  'admin.inbox.safety.noneDecided': 'No flag has been decided yet.',

  'admin.inbox.flag.paged': 'Paged {names} on {date}.',
  'admin.inbox.flag.context': 'In context',
  'admin.inbox.flag.noContext': 'The product shows nothing more for this type of flag.',
  'admin.inbox.flag.decision': 'Decision',
  'admin.inbox.flag.decisionLabel': 'What did you find?',
  'admin.inbox.decision.resolved': 'Resolved',
  'admin.inbox.decision.resolvedHelp': 'Something needed doing, and it has been dealt with.',
  'admin.inbox.decision.not_a_concern': 'Not a concern',
  'admin.inbox.decision.notAConcernHelp': 'You looked, and nothing needs doing.',
  'admin.inbox.flag.note': 'Note',
  'admin.inbox.flag.noteHelp':
    'Required. Say what you found and what you did. Only Owners read it, with the flag.',
  'admin.inbox.flag.decide': 'Close the flag',
  'admin.inbox.flag.needs': 'Choose a decision and write a note first.',
  'admin.inbox.flag.decided.resolved': 'Resolved by {name} on {date}.',
  'admin.inbox.flag.decided.not_a_concern': 'Marked not a concern by {name} on {date}.',
  'admin.inbox.decide.title': 'Close {id} as {how}?',
  'admin.inbox.decide.closes': 'The flag closes as {how} and leaves Safety and the Overview.',
  'admin.inbox.decide.note': 'Your note is kept with the flag.',
  'admin.inbox.decide.product': 'The product is told, so it can take its own next steps.',
  'admin.inbox.decide.undo':
    'A decision can’t be changed. If something more happens, the product raises a new flag.',
  'admin.inbox.decide.ok': 'Close as {how}',
  'admin.inbox.decide.done': '{id} is closed as {how}.',

  'admin.inbox.support.sub': 'Problems people reported from the app, oldest first.',
  'admin.inbox.support.tabs': 'Reports by state',
  'admin.inbox.support.listLabel': 'Reports',
  'admin.inbox.support.empty': 'No reports waiting.',
  'admin.inbox.support.noneClosed': 'No report has been closed yet.',
  'admin.inbox.reply.drafting': 'Drafting',
  'admin.inbox.reply.drafted': 'Draft ready',
  'admin.inbox.reply.sent': 'Sent',
  'admin.inbox.reply.none': 'No draft',
  'admin.inbox.report.title': 'Report: {category}',
  'admin.inbox.report.aboutNothing': 'Nothing in particular',
  'admin.inbox.report.text': 'What they wrote',
  'admin.inbox.report.replyTitle': 'Reply',
  'admin.inbox.report.reply.drafting':
    'A reply in {language} is being drafted. It will wait in AI drafts.',
  'admin.inbox.report.reply.drafted':
    'A reply in {language} waits in AI drafts. Edit it there and send it; sending closes the report.',
  'admin.inbox.report.replySent': 'Reply sent by {name} on {date}.',
  'admin.inbox.report.openDraft': 'Open the draft reply ({id})',

  'admin.inbox.drafts.sub':
    'What an AI agent, an API key or an MCP client asked to do. Nothing runs until you approve it; then it runs as them, and the audit log names you.',
  'admin.inbox.drafts.tabs': 'Drafts by state',
  'admin.inbox.drafts.listLabel': 'AI drafts',
  'admin.inbox.drafts.empty': 'No drafts waiting.',
  'admin.inbox.drafts.noneFinished': 'No draft has been finished yet.',
  'admin.inbox.caller.agent': '{name} (AI)',
  'admin.inbox.caller.apiKey': 'API key “{name}”',
  'admin.inbox.caller.mcp': '{name} for {person}',
  'admin.inbox.dial.draft': 'Draft',
  'admin.inbox.dial.ask_first': 'Ask first',
  'admin.inbox.draft.subOpen':
    '{caller} asks to do this. Once you approve it, it runs as them, and the audit log names you.',
  'admin.inbox.draft.subClosed': '{caller} asked to do this.',
  'admin.inbox.draft.endedBy': '{name}, {date}',
  'admin.inbox.draft.rule': 'The rule it follows, from “{playbook}”',
  'admin.inbox.draft.input': 'What it will do',
  'admin.inbox.draft.editHelp': 'Change anything before you send it.',
  'admin.inbox.draft.edited': 'You changed the draft.',
  'admin.inbox.draft.approve': 'Approve',
  'admin.inbox.draft.send': 'Send with my edits',
  'admin.inbox.draft.reject': 'Reject',
  'admin.inbox.approve.title': 'Approve “{action}”?',
  'admin.inbox.approve.titleEdited': 'Send “{action}” with your edits?',
  'admin.inbox.approve.edited': 'Your edits replace the draft’s {fields}.',
  'admin.inbox.approve.asAsked':
    'It runs as whoever asked, the audit log names you as approving it, and the draft closes.',
  'admin.inbox.approve.noUndo': 'This can’t be undone.',
  'admin.inbox.approve.done': '“{action}” ran.',
  'admin.inbox.reject.title': 'Reject “{action}”?',
  'admin.inbox.reject.nothing': 'Nothing runs. The draft closes as rejected.',
  'admin.inbox.reject.told': '{caller} is told it was rejected.',
  'admin.inbox.reject.undo': 'A rejected draft can’t be reopened; whoever asked can ask again.',
  'admin.inbox.reject.done': '“{action}” was rejected.',

  'admin.inbox.alerts.sub':
    'Problems in how the product runs. Each closes by itself once the problem is over.',
  'admin.inbox.alerts.tabs': 'Alerts by state',
  'admin.inbox.alerts.listLabel': 'Alerts',
  'admin.inbox.alerts.empty': 'No alerts. Everything runs as it should.',
  'admin.inbox.alerts.noneClosed': 'No alert has closed yet.',
  'admin.inbox.alerts.closedItself': 'By itself, {date}',
  'admin.inbox.alerts.closedBy': 'By {name}, {date}',
  // Closing a report, names and words the screens put in (v0.6 S18)
  'admin.inbox.reply.closed': 'Closed',
  'admin.inbox.report.closedBy': 'Closed without a reply by {name} on {date}.',
  'admin.inbox.report.closeTitle': 'Close without a reply',
  'admin.inbox.report.closeHelp':
    'When no reply is needed, close the report with a note saying why. The person who reported it isn’t told.',
  'admin.inbox.report.closeNoteHelp': 'Required. Only Owners read it, with the report.',
  'admin.inbox.report.close': 'Close without a reply',
  // Why no draft waits, and replying by hand (v0.6 S18b)
  'admin.inbox.report.noDraft.off':
    'No reply was drafted: drafting replies is switched off. Write the reply here.',
  'admin.inbox.report.noDraft.kept':
    'No reply is drafted for reports here: this product keeps what people write in them away from AI. Write the reply here.',
  'admin.inbox.report.noDraft.rejected':
    'The drafted reply was rejected in AI drafts. Write the reply here.',
  'admin.inbox.report.noDraft.declined':
    'AI left this report to a person: the support playbook asks for one, it couldn’t write a good reply, or it wasn’t available. Write the reply here.',
  'admin.inbox.report.write.label': 'Your reply',
  'admin.inbox.report.write.toMember':
    'Emailed to {name}. Write it in {language}, the language they wrote in.',
  'admin.inbox.report.write.toMembers':
    'Emailed to the account’s members, naming {name}. Write it in {language}, the report’s language; the rest of each email is in the member’s own language.',
  'admin.inbox.report.write.send': 'Send the reply',
  'admin.inbox.report.write.needs': 'Write the reply first.',
  'admin.inbox.replyReport.title': 'Send the reply to {id}?',
  'admin.inbox.replyReport.toMember': 'Your reply is emailed to {name}, as you wrote it.',
  'admin.inbox.replyReport.toMembers':
    'Your reply is emailed to each of the account’s members as you wrote it, naming {name}. The rest of each email is in their own language.',
  'admin.inbox.replyReport.closes': 'The report closes as replied and leaves Support’s open list.',
  'admin.inbox.replyReport.undo': 'A sent email can’t be taken back.',
  'admin.inbox.replyReport.done': 'Reply sent. {id} is closed.',
  'admin.inbox.replyReport.unreachable':
    'Nobody can be emailed this reply any more: the person who reported it, or every member of the account, is gone. Close the report with a note instead.',
  'admin.inbox.report.closeNeeds': 'Write a note first.',
  'admin.inbox.closeReport.title': 'Close {id} without a reply?',
  'admin.inbox.closeReport.closes': 'The report closes and leaves Support’s open list.',
  'admin.inbox.closeReport.silent': 'No reply is sent: the person who reported it hears nothing.',
  'admin.inbox.closeReport.note': 'Your note is kept with the report.',
  'admin.inbox.closeReport.undo':
    'A closed report can’t be opened again. If the problem comes back, the person can report it again.',
  'admin.inbox.closeReport.done': '{id} is closed without a reply.',
  'admin.inbox.from.member': 'A member',
  'admin.inbox.from.profile': 'A profile',
  'admin.inbox.from.account': 'An account',
  'admin.inbox.caller.keyGone': 'no longer listed',
  'admin.inbox.caller.mcpClient': 'An MCP client',
  'admin.inbox.flagTypes.report': 'A reported problem',
  'admin.inbox.categories.problem': 'Problem',
  'admin.inbox.refs.session': 'A session',
  'admin.inbox.fields.text': 'Text',
  'admin.inbox.fields.note': 'Note',
  'admin.inbox.fields.reason': 'Reason',
  'admin.inbox.fields.body': 'Input',
  'admin.inbox.alert.dailyCap.title': 'Daily cap reached: {purpose}',
  'admin.inbox.alert.dailyCap.detail':
    'Spend on {day} reached this purpose’s daily cap, so its calls stop until the next day’s first call. Raise the cap in AI › Profiles.',
} satisfies Record<string, string>;
