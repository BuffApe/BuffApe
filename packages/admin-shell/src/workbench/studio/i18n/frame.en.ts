/**
 * The studio frame's strings: the top bar, the rail, the agent's panel. English is the source;
 * Spanish is in `frame.es.json`. Names, paths and a person's own words are data, shown as they are.
 */
export default {
  'studio.unavailable.why': 'Why is {control} unavailable?',
  'studio.unavailable.policyLine': '{policy} · {state}',
  'studio.unavailable.policyOn': 'On · read only',
  'studio.unavailable.policyWarns': 'Warns only · read only',
  'studio.unavailable.cause.notBuilt': 'Not built here yet',
  'studio.unavailable.cause.warns': 'Warned, not enforced',
  'studio.unavailable.cause.builtIn': 'Built in, not editable here',
  'studio.unavailable.cause.rights': 'Required right missing',
  'studio.unavailable.cause.unknown': 'Status unknown',
  'studio.unavailable.reason.project':
    'Project switching is not built in this studio yet. Stay in the current project.',
  'studio.unavailable.reason.help':
    'In-studio Help is not built yet. No help panel opens from this control.',
  'studio.unavailable.reason.chats':
    'The {tab} tab is not built yet. Who does what remains available below.',
  'studio.unavailable.reason.live': 'The {page} page is not built in this studio yet.',
  'studio.unavailable.reason.setup':
    'Live needs a configured destination, a valid address and passing release checks. Complete those prerequisites before a person with release rights decides to go live.',
  'studio.unavailable.reason.rights':
    'You do not have the release right. Ask a person who already holds it to review the release; this control cannot grant it.',
  'studio.unavailable.reason.unknown':
    'The studio cannot confirm the Live prerequisites. Unknown does not mean ready. Confirm the facts before a release decision.',
  'studio.unavailable.reason.cross':
    'Nothing here stops one agent from both coding and validating. The ape who command warns when they match. To validate with a different agent, choose it under {role} above.',
  'studio.unavailable.reason.fallback':
    'When an agent cannot run and the default agent is ready, the default takes over and the chat says so. This is built in; this studio has no setting for it.',
  'studio.frame.title': 'Studio',
  'studio.frame.documentTitle': '{name} studio',
  'studio.frame.project': 'Project: {name}',
  'studio.frame.level': 'You’re on',
  'studio.frame.level.auto': 'Autopilot',
  'studio.frame.level.guide': 'You drive',
  'studio.frame.level.review': 'Review',
  'studio.frame.level.lead': 'Lead',
  'studio.frame.help': 'Help',
  'studio.frame.dark': 'Dark mode',
  'studio.frame.panel': 'Agent panel',
  'studio.frame.branch': 'Branch',

  // The loop's steps, then the product's places
  'studio.frame.rail.loop': 'The loop',
  'studio.frame.rail.places': 'Your product',
  'studio.frame.rail.foundations': 'Foundations',
  'studio.frame.rail.computer': 'This computer',
  'studio.frame.rail.computerShort': 'this computer',
  'studio.frame.rail.step': 'Step {n}',
  'studio.frame.rail.next': '{step} — Next',
  'studio.frame.rail.done': 'Done',
  'studio.frame.page.brief': 'Brief',
  'studio.frame.page.plan': 'Plan',
  'studio.frame.page.brand': 'Brand',
  'studio.frame.page.journeys': 'Journeys',
  'studio.frame.page.prototype': 'Prototype',
  'studio.frame.page.build': 'Build',
  'studio.frame.page.release': 'Release',
  'studio.frame.page.live': 'Live and learn',
  'studio.frame.page.work': 'Work',
  'studio.frame.page.issues': 'Issues',
  'studio.frame.page.extensions': 'Extensions',
  'studio.frame.page.extension': 'Extension',
  'studio.frame.page.setup': 'Setup',
  'studio.frame.page.agents': 'Agents',
  'studio.frame.page.devices': 'Test devices',
  'studio.frame.page.dev': 'Dev server',
  'studio.frame.place.release': 'Releases',
  'studio.frame.place.live': 'Live',
  'studio.frame.hint.brief': 'What it is, who it’s for, how it earns',
  'studio.frame.hint.plan': 'Milestones, changes, extensions',
  'studio.frame.hint.brand': 'Name, voice and look',
  'studio.frame.hint.journeys': 'Each role, step by step',
  'studio.frame.hint.prototype': 'Both apps, playable, versioned',
  'studio.frame.hint.build': 'Threads, checks, one merge at a time',
  'studio.frame.hint.release': 'To your server, when you say',
  'studio.frame.hint.live': 'Running well; what people hit, back to the plan',
  'studio.frame.waiting': '{count} waiting on you',

  // The approvals that always need a person
  'studio.frame.seal.todo': 'A person approves this step',
  'studio.frame.seal.done': 'Approved',
  'studio.frame.seal.unknown':
    'Reading who approves this step; the studio checks again in a moment',
  'studio.frame.seal.legend': 'Always a person',
  'studio.frame.seal.key': 'Steps a person approves',
  'studio.frame.seal.what':
    'Development: release, deployment, money, production actions and named-person approvals. Business automation: child safety, consent, privacy-request sign-off, deleting data, refunds above the playbook limit, security and access changes, publishing content sets, and publishing or rolling back an AI purpose’s profile.',
  'studio.frame.seal.only': 'Approval needed',

  // The default agent, on the rail's foot
  'studio.frame.agent.default': '{name} · default',
  'studio.frame.agent.working': 'Working',
  'studio.frame.agent.defaultLine': 'Default agent',
  'studio.frame.settings': 'Settings',
  'studio.frame.settings.language': 'Language',
  'studio.frame.settings.person': 'Some decisions always wait for a person. The level lists them.',
  'studio.frame.settings.host': 'Your host starts the agents and applies their limits.',

  // The agent's panel
  'studio.frame.panel.title': 'Your agent',
  'studio.frame.panel.where': 'Default agent · on {where}',
  'studio.frame.panel.earlier': 'Show earlier',
  'studio.frame.panel.about': 'About: {page}',
  'studio.frame.panel.placeholder': 'Ask, or say what to change',
  'studio.frame.panel.hint': 'Enter to send · it works on a branch, never on main',
  'studio.frame.panel.hintLoop': "Enter to send · it writes this step's files on main",
  'studio.frame.panel.hintChange': "Enter to send · it works on {change}'s branch",
  'studio.frame.panel.send': 'Send',
  'studio.frame.panel.you': 'You',
  'studio.frame.panel.tableRegion': 'Reply table · scroll horizontally',
  'studio.frame.panel.tableHelp': 'Scroll across to read every column.',
  'studio.frame.panel.system': 'A note from the studio',

  // The product's own apps, drawn in place
  'studio.frame.app.none': 'The app shows here.',
  'studio.frame.app.start': 'It runs while ape dev does.',

  // On a narrow screen the three regions are tabs
  'studio.frame.narrow': 'Regions',
  'studio.frame.narrow.page': 'Page',
  'studio.frame.narrow.loop': 'The loop',
  'studio.frame.narrow.agent': 'Agent',
  'studio.frame.lines.tool.read': 'Read {target}',
  'studio.frame.lines.tool.readMany': 'Read {count, plural, one {# file} other {# files}}',
  'studio.frame.lines.tool.edit': 'Edited {target}',
  'studio.frame.lines.tool.editMany': 'Edited {count, plural, one {# file} other {# files}}',
  'studio.frame.lines.tool.write': 'Wrote {target}',
  'studio.frame.lines.tool.search': 'Searched for {target}',
  'studio.frame.lines.tool.ran': 'Ran',
  'studio.frame.lines.refused': 'Not allowed in this step',
  'studio.frame.lines.refusal.redirect':
    'Redirected output needs separate permission for {target}, so run the check by itself in the foreground.',
  'studio.frame.lines.refusal.monitor':
    'Monitor can run its own commands, so run the check directly in the foreground.',
  'studio.frame.lines.refusal.taskOutput':
    'Claude needs permission to read the task output ({target}), so run the check in the foreground.',
  'studio.frame.lines.refusal.command':
    'Claude needs permission to run {target} in this step, so use a listed command or ask the person to run it.',
  'studio.frame.lines.refusal.permission':
    'Claude needs permission {verb, select, read {to read {target}} edit {to edit {target}} write {to write {target}} search {to search for {target}} other {to use {target}}} in this step, so ask the person how to continue.',
  'studio.frame.lines.end': 'Done in {time}',
  'studio.frame.lines.scenes': 'Scenes this turn changed',
  'studio.frame.lines.openScene': 'Open {title} in the preview',
  'studio.frame.lines.changed': 'Changed, open in preview:',
  'studio.frame.lines.endRefused':
    '{count, plural, one {# call refused} other {# calls refused}}: {agent} went on without {count, plural, one {it} other {them}}',
  'studio.frame.lines.endFailed': 'Stopped after {time}',
  'studio.frame.lines.unsaved':
    '{count, plural, one {# file is} other {# files are}} not saved in this change.',
  'studio.frame.lines.saveUnreadable':
    'The studio could not confirm which files are saved in this change.',
  'studio.frame.lines.permission.title': 'Needs your OK outside the studio',
  'studio.frame.lines.permission.read':
    '{agent} asked to read {path}, outside this product. The studio doesn’t grant that.',
  'studio.frame.lines.permission.how':
    'To allow it, add the folder to {setting} in {file} yourself.',
  'studio.frame.lines.permission.add': 'Add this, then try again:',
  'studio.frame.lines.permission.manual':
    'To allow it, merge this one folder into {setting} in the git-ignored {file} yourself, keeping existing settings.',
  'studio.frame.lines.permission.scope':
    'This lets Claude Code read and change files in that folder.',
  'studio.frame.lines.permission.copy': 'Copy snippet',
  'studio.frame.lines.permission.copied': 'Snippet copied.',
  'studio.frame.lines.permission.copyFailed': 'Couldn’t copy. Select and copy the snippet.',
  'studio.frame.lines.permission.skip': 'Continue without it',
  'studio.frame.lines.tool.other': 'Tool: {target}',
  'studio.frame.lines.sameAgent':
    'The same agent codes and validates. Choose a different agent in Agents for a second pair of eyes.',
  'studio.frame.turn.stop': 'Stop',
  'studio.frame.turn.stopLabel': 'Stop this turn',
  'studio.frame.turn.workingFor': 'Working · {time}',
  'studio.frame.turn.sending': 'Sending',
  'studio.frame.turn.queued': 'Sends when this turn ends',
  'studio.frame.turn.unqueue': 'Back to the box',
  'studio.frame.turn.tryAgain': 'Try again',
  'studio.frame.turn.failureTitle': 'This turn didn’t finish',
  'studio.frame.turn.failureDetails': 'Details',
  'studio.frame.turn.agentNotReady': "{agent} isn't ready on this computer",
  'studio.frame.turn.agentNotReadyWhy':
    'Send waits until it is. Set it up in Agents, or pick another agent there.',
  'studio.frame.refused.title': 'Not completed: the agent was refused',
  'studio.frame.refused.continued':
    'The studio did not run one command in this step; the agent carried on.',
  'studio.frame.refused.hidden':
    'A call that used a private file or setting (its details are hidden)',
  'studio.frame.refused.op.read': 'Reading {target}',
  'studio.frame.refused.op.edit': 'Editing {target}',
  'studio.frame.refused.op.write': 'Writing {target}',
  'studio.frame.refused.op.search': 'Searching for {target}',
  'studio.frame.refused.op.ran': 'Running {target}',
  'studio.frame.refused.op.other': 'Using the tool {target}',
  'studio.frame.refused.help':
    'The studio can’t change what the agent is allowed to do. You can carry on without it.',
  'studio.frame.refused.helpShort':
    'The studio can’t change what the agent is allowed to do. This call is shown shortened or redacted, so it can’t be asked for again as it was. You can carry on without it.',
  'studio.frame.refused.helpAgain':
    'The studio can’t change what the agent is allowed to do. Asking again keeps the same access, so it may be refused again. You can also carry on without it.',
  'studio.frame.refused.again': 'Ask the agent to try again',
  'studio.frame.refused.skip': 'Continue without it',
  'studio.frame.refused.sayAgain':
    'Please try this again, with the access you already have: {operation}. If it is refused again, say so; do not report it as done.',
  'studio.frame.refused.saySkip':
    'Continue without this: {operation}. It was skipped, so do not report its result or changes.',
  'studio.frame.turn.permission.skip': 'Go on without it',
  'studio.frame.turn.permission.continue':
    'Continue without that read. Use only the files you are already allowed to read.',
  'studio.frame.turn.stuck.title': 'The studio can’t tell whether {agent} is still running',
  'studio.frame.turn.stuck.why':
    'It lost track of the agent, for example after the studio restarted.',
  'studio.frame.turn.stuck.do':
    'Close {agent} first: its terminal or its window. Then clear this turn.',
  'studio.frame.turn.stuck.what':
    'Clearing forgets this turn and frees the step. It never stops any process.',
  'studio.frame.turn.stuck.clear': 'Clear this turn',
  'studio.frame.turn.stuck.wait': 'Keep waiting',
  'studio.frame.turn.stuck.cleared': 'Turn cleared and marked stopped. You can send again.',
  'studio.frame.allow.title': '{agent} wants to read a folder',
  'studio.frame.allow.why': 'It’s outside this product, so it needs your OK.',
  'studio.frame.allow.allow': 'Allow this folder',
  'studio.frame.allow.allowing': 'Allowing…',
  'studio.frame.allow.notNow': 'Not now',
  'studio.frame.allow.fine':
    'It can read this folder in every turn of this product. The studio saves it in .claude/settings.local.json, where you can remove it.',
  'studio.frame.allow.done': 'Folder allowed.',
  'studio.frame.allow.retrying': 'Folder allowed. {agent} is trying again.',
  'studio.frame.allow.askAgain': 'Folder allowed. Ask again when you’re ready.',
  'studio.frame.allow.failed': 'The folder wasn’t allowed. Try again.',
  'studio.frame.platforms.title': 'Platforms',
  'studio.frame.platforms.why':
    'The Plan step can’t change platforms. Pick them here, then change them in Setup.',
  'studio.frame.platforms.webAlways': 'Always on',
  'studio.frame.platforms.change': 'Change in Setup',
  'studio.frame.platforms.fine':
    'Setup opens with these switched. The plan updates after you save there.',
  'studio.frame.waiting.title': 'Waiting for your direction',
  'studio.frame.waiting.asks': '{agent} asks: “{question}”',
  'studio.frame.waiting.answer': 'Answer',
  'studio.frame.ask.title': '{agent} wants to run',
  'studio.frame.ask.why': 'It isn’t on this step’s list yet ({parts}). The turn waits for you.',
  'studio.frame.ask.download':
    'It can be allowed once only: it downloads from the network, or reaches outside this step’s files. The turn waits for your answer.',
  'studio.frame.ask.unsure.mention':
    'This command mentions `{mention}`; the studio couldn’t tell if it runs it. It can be allowed once only. The turn waits for your answer.',
  'studio.frame.ask.unsure.pattern':
    'This command uses a pattern that could reach `{mention}`; the studio couldn’t tell. It can be allowed once only. The turn waits for your answer.',
  'studio.frame.ask.unsure.budget':
    'This command is too long or too nested for the studio to check. It can be allowed once only. The turn waits for your answer.',
  'studio.frame.ask.unsure.heredoc':
    'A here-document in this command never ends, so the studio couldn’t tell what runs after it. It can be allowed once only. The turn waits for your answer.',
  'studio.frame.ask.unsure.stdin':
    'This command hands a shell or interpreter its script on standard input, which the studio can’t check. It can be allowed once only. The turn waits for your answer.',
  'studio.frame.ask.unsure.expression':
    'This command runs text as a command (Invoke-Expression), which the studio can’t check. It can be allowed once only. The turn waits for your answer.',
  'studio.frame.ask.once': 'Allow once',
  'studio.frame.ask.always': 'Always allow in this step',
  'studio.frame.ask.deny': 'Refuse',
  'studio.frame.ask.answering': 'Answering…',
  'studio.frame.ask.failed': 'The studio couldn’t pass your answer on. Try again.',
  'studio.frame.ask.fine':
    'Always allow keeps this exact command for this step, on this computer only.',
  'studio.frame.ask.paused': 'Paused until you answer',
  'studio.frame.ask.onceDone': 'Allowed once. {agent} goes on.',
  'studio.frame.ask.alwaysDone': 'Always allowed in this step. {agent} goes on.',
  'studio.frame.ask.alwaysWhere':
    'Kept in this product’s own settings on this computer (.claude/settings.local.json).',
  'studio.frame.ask.refusedTitle': 'Refused',
  'studio.frame.ask.refusedTold': '{agent} was told:',
  'studio.frame.ask.refusedWhy': '`{parts}` isn’t allowed here.',
  'studio.frame.ask.refusedNext': 'It goes on without it.',
  'studio.frame.limit.title': 'This can’t be allowed here',
  'studio.frame.limit.kind.secrets': 'Reading a folder of sign-ins or keys',
  'studio.frame.limit.kind.settings': 'Production settings',
  'studio.frame.limit.kind.deploy': 'Deploying',
  'studio.frame.limit.kind.push': 'Pushing with git',
  'studio.frame.limit.kind.publish': 'Publishing a package',
  'studio.frame.limit.kind.release': 'Publishing a release',
  'studio.frame.limit.kind.approval': 'Writing an approval record',
  'studio.frame.limit.kind.commit': 'Committing from a design step on Autopilot',
  'studio.frame.limit.next':
    'Only a person does this. Nothing was run: copy the command and run it in your own terminal when you’re ready.',
  'studio.frame.limit.copy': 'Copy the command',
  'studio.frame.limit.copied': 'Command copied.',
  'studio.frame.limit.copyFailed': 'Couldn’t copy. Select the command and copy it.',
  'studio.frame.limit.long':
    'This command was shortened in the chat, so it can’t be copied whole from here.',
  'studio.frame.limit.list':
    'Never allowed at any level: folders of sign-ins or keys, production settings, deploys, git push, publishing a package or a release, writing an approval record. On Autopilot, a design step makes no commit.',
};
