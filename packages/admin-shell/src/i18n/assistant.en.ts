/**
 * Assistant strings (items 4 and 5): the console page where an operator asks in plain
 * words, what the assistant looked at, the ways to reach people, and a plan approved once. The
 * English source; Spanish is in `assistant.es.json`.
 */
export default {
  'admin.assistant.otherChannel': 'Another channel',
  'admin.assistant.otherData': 'Other data',
  'admin.assistant.askFailed': 'The assistant could not answer',
  'admin.assistant.askFailedBody':
    'The run failed or your access changed. Ask again to start a new run.',
  'admin.assistant.readRefused': 'The read was refused.',
  'admin.assistant.lookingUp': 'Looking it up…',
  'admin.assistant.readLabel': 'Read: {action}',
  'admin.assistant.read.refused': 'The read was refused.',
  'admin.assistant.ordinary': 'ordinary data only',
  'admin.assistant.otherKinds': 'sensitive kinds not listed here; reads outside your access',
  'admin.assistant.kind.content': 'written content',
  'admin.assistant.kind.contact': 'contact details',
  'admin.assistant.channel.email': 'Email',
  'admin.assistant.channel.push': 'Push notifications',
  'admin.assistant.title': 'Assistant',
  'admin.assistant.crumb': 'Admin',
  'admin.assistant.sub':
    'Ask in plain words. It looks things up and drafts a plan; nothing goes out until you approve it.',
  'admin.assistant.askTitle': 'Ask the assistant',
  'admin.assistant.askLabel': 'What do you want to know or do?',
  'admin.assistant.askPlaceholder':
    'For example: email the people who answered the form a certain way',
  'admin.assistant.dataClass': 'It sees {sees}. It keeps out {keepsOut}.',
  'admin.assistant.ask': 'Ask',
  'admin.assistant.can.lookup': 'Looks things up.',
  'admin.assistant.can.lookupBody':
    'It reads with the same actions you can reach, such as a form’s answers or your people.',
  'admin.assistant.can.reach': 'Finds ways to reach people.',
  'admin.assistant.can.reachBody':
    'It checks which channels can send, and who agreed to which. Only a person can agree.',
  'admin.assistant.can.plan': 'Drafts a plan.',
  'admin.assistant.can.planBody':
    'You edit it and approve it once. It never changes code and never sends on its own.',
  'admin.assistant.examples': 'Try one of these',
  'admin.assistant.youAsked': 'You asked',
  'admin.assistant.askNew': 'Ask something else',
  'admin.assistant.readsTitle': 'What I looked at',
  'admin.assistant.readsHelp': 'Each is an action you can reach, called only to read.',
  'admin.assistant.readsFolded':
    '{count, plural, one {What I looked at (# action)} other {What I looked at (# actions)}}',
  'admin.assistant.read.running': 'Reading now…',
  'admin.assistant.read.next': 'Next',
  'admin.assistant.read.done': 'Read',
  'admin.assistant.channelsTitle': 'Ways to reach the {count} people I found',
  'admin.assistant.channelsHelp':
    'Only people who agreed to a channel are included. I can’t change anyone’s choice.',
  'admin.assistant.channel.canSend': 'Can send',
  'admin.assistant.channel.cannotSend': 'Can’t send',
  'admin.assistant.channel.meter': '{agreed} of {found} agreed to {channel}',
  'admin.assistant.person.none': 'Agreed to nothing',
  'admin.assistant.peopleTitle': 'Who agreed to what',
  'admin.assistant.peopleMore': '{count, plural, one {and # more} other {and # more}}',
  'admin.assistant.answerTitle': 'Answer',
  'admin.assistant.makePlan': 'Propose a plan',
  'admin.assistant.reach': '{count, plural, one {# person} other {# people}} · {channel}',
  'admin.assistant.reachNone': 'Reaches no one',
  'admin.assistant.costAi': 'AI {amount}',
  'admin.assistant.costSend': 'Sending {amount}',
  'admin.assistant.noCharge': 'No charge',
  'admin.assistant.when.now': 'Right after you approve',
  'admin.assistant.when.at': 'At {date}',
  'admin.assistant.alwaysHuman': 'Asks you on its own',
  'admin.assistant.state.done': 'Done',
  'admin.assistant.state.running': 'Running',
  'admin.assistant.state.next': 'Next',
  'admin.assistant.state.failed': 'Failed',
  'admin.assistant.state.not-run': 'Did not run',
  'admin.assistant.state.waiting': 'Waiting for your approval',
  'admin.assistant.state.refused': 'Kept out',
  'admin.assistant.refused.title': 'The AI can’t use “{field}”',
  'admin.assistant.waiting.title': 'This step asks you on its own',
  'admin.assistant.waiting.body':
    'Some actions always need a person, even inside a plan you approved. The steps after it wait.',
  'admin.assistant.waiting.open': 'Open in Approvals',
  'admin.assistant.failed.title': 'This step failed',
  'admin.assistant.failed.retry': 'Run again from step {n}',
  'admin.assistant.editNamed': 'Edit {action}',
  'admin.assistant.removeNamed': 'Remove {action}',
  'admin.assistant.progress.running': 'Running as {name}’s approval {id}: {done} of {total} done',
  'admin.assistant.progress.runningBody':
    'It runs one step at a time, stops at the first failure and records every step.',
  'admin.assistant.progress.stopped': 'Stopped. Nothing after the failed step ran.',
  'admin.assistant.progress.stoppedBody':
    'The plan stopped. Check the steps already done and fix the cause before making and approving a new plan.',
  'admin.assistant.progress.done': 'Done. All {total} steps ran.',
  'admin.assistant.progress.doneBody':
    'Approved by {name} on {date} as {id}. Each step is in the audit below.',
  'admin.assistant.totals':
    '{steps, plural, one {# step} other {# steps}} · {people, plural, one {# person} other {# people}} · AI {ai} · sending {send}',
  'admin.assistant.approveHelp':
    'Approving runs the steps one at a time as you, stops at the first failure and records each one. Steps that always need a person still ask you.',
  'admin.assistant.approve': 'Approve the plan',
  'admin.assistant.discard': 'Discard the plan',
  'admin.assistant.bar': '{steps, plural, one {# step} other {# steps}} will run once you approve',
  'admin.assistant.auditTitle': 'Audit',
  'admin.assistant.edit.title': 'Edit: {action}',
  'admin.assistant.edit.remove': 'Remove this step',
  'admin.assistant.edit.save': 'Save the step',
  'admin.assistant.edit.when': 'When it runs',
  'admin.assistant.edit.reach':
    'Reaches {count, plural, one {# person} other {# people}} by {channel}: only those who agreed.',
  'admin.assistant.edit.help': 'Nothing runs until you approve the whole plan.',
  'admin.assistant.unknown': 'Unknown',
  'admin.assistant.reachUnknown': 'Reach unknown',
  'admin.assistant.sendUnknown': 'Sending cost unknown',
  'admin.assistant.you': 'you',
  'admin.assistant.actionLabel': 'Action: {action}',
  'admin.assistant.input': 'Input',
  'admin.assistant.recipients': 'Recipients',
  'admin.assistant.auditSelf':
    'The step “{action}” of your plan {state, select, done {ran} failed {failed} notRun {did not run} waiting {waits for a decision} refused {was kept out} running {is running} other {has no outcome}}, under approval {approval}.',
  'admin.assistant.auditOther':
    'The step “{action}” of the plan for {operator} {state, select, done {ran} failed {failed} notRun {did not run} waiting {waits for a decision} refused {was kept out} running {is running} other {has no outcome}}, under approval {approval}.',
  'admin.assistant.writeFailed': 'The plan could not be changed.',
  'admin.assistant.invalidInput': 'Enter valid input and a valid scheduled time.',
  'admin.assistant.edit.at': 'Scheduled date and time (YYYY-MM-DD HH:mm)',
  'admin.assistant.continue': 'Go on',
  'admin.assistant.progress.waiting': 'Waiting for a decision in Approvals',
  'admin.assistant.reason.unreachable': 'You can no longer reach this action.',
  'admin.assistant.reason.not_action': 'This is a read, not an action.',
  'admin.assistant.reason.closed': 'This action has no AI door.',
  'admin.assistant.reason.carries': 'The data class or the product keeps this data out.',
  'admin.assistant.reason.bad_input':
    'The input does not match the action’s fields. Edit the input or remove this step.',
  'admin.assistant.failure.action_failed': 'The action failed.',
  'admin.assistant.failure.interrupted':
    'The worker stopped during this action. Its outcome is unknown.',
  'admin.assistant.failure.fingerprint': 'The steps no longer match the approval.',
  'admin.assistant.failure.decision_rejected': 'The waiting action was declined.',
  'admin.assistant.failure.todo':
    'Check the action’s result before making and approving a new plan.',
  'admin.assistant.totalsUnknown':
    '{steps, plural, one {# step} other {# steps}} · reach unknown · AI {ai} · sending {send}',
  'admin.assistant.listedRecipients':
    '{count, plural, one {# recipient listed in its input} other {# recipients listed in its input}}',
  'admin.assistant.totalsListed':
    '{steps, plural, one {# step} other {# steps}} · {people, plural, one {# recipient listed in its input} other {# recipients listed in its input}} · AI {ai} · sending {send}',
  'admin.assistant.advanced': 'Advanced',
  'admin.assistant.rawInput': 'Original input (read only)',
  'admin.assistant.yes': 'Yes',
  'admin.assistant.no': 'No',
  'admin.assistant.progress.runningSelf':
    'Running under your approval {id}: {done} of {total} done',
  'admin.assistant.progress.doneSelf':
    'You approved this plan on {date} as {id}. Each step is in the audit below.',
  'admin.assistant.stop': 'Stop the plan',
  'admin.assistant.stopHelp': 'A running action finishes. The remaining steps will not run.',
  'admin.assistant.progress.stopping': 'Stopping after the current step',
  'admin.assistant.progress.stoppedWaiting': 'Stopped. One call still waits in Approvals.',
  'admin.assistant.progress.stoppedWaitingBody':
    'Stop again to withdraw it. If someone approves it first, it runs and the plan ends.',
  'admin.assistant.progress.stoppingBody':
    'The action already running will finish. The remaining steps will not run.',
  'admin.assistant.progress.personStopped': 'You stopped this plan',
  'admin.assistant.progress.personStoppedBody':
    'Steps already done stay done. The remaining steps did not run.',
} as const;
