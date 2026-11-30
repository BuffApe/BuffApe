/**
 * Automation strings: Dials and Playbooks (the `automation` feature, v0.6). The English source;
 * Spanish is in `automation.es.json`.
 */
export default {
  'admin.rail.automation': 'Automation',
  'admin.rail.dials': 'Dials',
  'admin.rail.playbooks': 'Playbooks',

  // Dials and Playbooks (v0.6, version P2)
  'admin.automation.dials.sub':
    'When an AI agent, an API key or an MCP client asks to take an action, its dial decides what happens. A person in this console always acts directly.',
  'admin.automation.dials.empty': 'No actions are offered to machines or agents yet.',
  'admin.automation.cols.action': 'Action',
  'admin.automation.cols.risk': 'Risk',
  'admin.automation.cols.dial': 'Dial',
  'admin.automation.cols.records': 'Last 30 days',
  'admin.automation.cols.change': 'Change',
  'admin.automation.dial.off': 'Off',
  'admin.automation.dial.draft': 'Draft',
  'admin.automation.dial.ask_first': 'Ask first',
  'admin.automation.dialHelp.off': 'Refused: nothing waits for a person.',
  'admin.automation.dialHelp.draft': 'Waits in AI drafts: a person edits it, then sends it.',
  'admin.automation.dialHelp.ask_first':
    'Waits in AI drafts: a person approves it as it is, or rejects it.',
  'admin.automation.risk.high': 'High risk',
  'admin.automation.risk.low': 'Low risk',
  'admin.automation.alwaysHuman': 'Always a person',
  'admin.automation.byDefault': 'As it starts',
  'admin.automation.formerOperator': 'No longer an operator',
  'admin.automation.changedBy': 'Changed by {name}, {date}',
  'admin.automation.records.none': 'Nothing asked yet',
  'admin.automation.records.approved': '{count, plural, one {# approved} other {# approved}}',
  'admin.automation.records.edited': '{count, plural, one {# edited} other {# edited}}',
  'admin.automation.records.rejected': '{count, plural, one {# rejected} other {# rejected}}',
  'admin.automation.change': 'Change',
  'admin.automation.changeNamed': 'Change the dial for {action}',
  'admin.automation.sheet.title': 'Dial for {action}',
  'admin.automation.sheet.save': 'Continue',
  'admin.automation.sheet.default.high': 'High-risk actions start at Draft.',
  'admin.automation.sheet.default.low': 'Low-risk actions start at Ask first.',
  'admin.automation.confirm.title': 'Change the dial for {action}?',
  'admin.automation.confirm.fromTo': 'From {from} to {to}.',
  'admin.automation.confirm.then.off':
    'Agents, API keys and MCP clients that ask for it are refused.',
  'admin.automation.confirm.then.draft':
    'Each request waits in AI drafts for a person to edit and send.',
  'admin.automation.confirm.then.ask_first':
    'Each request waits in AI drafts for a person to approve or reject.',
  'admin.automation.confirm.waiting': 'Drafts already waiting stay as they are.',
  'admin.automation.confirm.console': 'People in this console still act directly.',
  'admin.automation.confirm.undo': 'Set it back to {from} here at any time.',
  'admin.automation.confirm.ok': 'Set to {to}',
  'admin.automation.confirm.done': '{action} is now {to}.',
  'admin.automation.playbooks.sub':
    "How each task is done, in the product's own words. AI drafts cite their rules, and MCP clients get each one as a prompt.",
  'admin.automation.playbooks.cols.playbook': 'Playbook',
  'admin.automation.playbooks.cols.prompt': 'MCP prompt',
  'admin.automation.playbooks.empty':
    "No playbooks yet. Add Markdown files to the product's playbooks folder.",
  'admin.automation.playbooks.readOnly': "Read-only: it changes in the product's code.",
  'admin.automation.playbooks.prompt': 'MCP clients get it as the prompt {key}.',
  'admin.automation.playbooks.back': 'All playbooks',
} satisfies Record<string, string>;
