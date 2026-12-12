export const en = {
  'chat.lines.read': 'Read {target}',
  'chat.lines.edit': 'Edited {target}',
  'chat.lines.write': 'Wrote {target}',
  'chat.lines.search': 'Searched for {target}',
  'chat.lines.ran': 'Ran {target}',
  'chat.lines.fetch': 'Looked up {target}',
  'chat.lines.other': 'Tool: {target}',
  'chat.lines.refused': 'Not allowed in this step',
  'chat.lines.refusal.redirect':
    'Redirected output needs separate permission for {target}, so run the check by itself in the foreground.',
  'chat.lines.refusal.monitor':
    'Monitor can run its own commands, so run the check directly in the foreground.',
  'chat.lines.refusal.taskOutput':
    'Claude needs permission to read the task output ({target}), so run the check in the foreground.',
  'chat.lines.refusal.command':
    'Claude needs permission to run {target} in this step, so use a listed command or ask the person to run it.',
  'chat.lines.refusal.permission':
    'Claude needs permission {verb, select, read {to read {target}} edit {to edit {target}} write {to write {target}} search {to search for {target}} other {to use {target}}} in this step, so ask the person how to continue.',
  'chat.lines.permission':
    'Needs your OK to read a folder outside the product: {path}. Allow it in the studio, or go on without it.',
  'chat.lines.allowed': '{by} allowed the agent to read {path}.',
  'chat.lines.askOnce': 'Allowed once: {command}',
  'chat.lines.askAlways': 'Always allowed in this step: {command}',
  'chat.lines.askRefused': 'Not allowed: {command}',
  'chat.lines.askEnded': 'Nobody answered, so this did not run: {command}',
  'chat.ask.switchMode': 'Switch to mode: {mode}',
  'chat.ask.none': 'The agent isn’t waiting for this answer any more.',
  'chat.ask.onceOnly': 'This one can only be allowed once.',
  'chat.allow.none': 'This message asks for no folder.',
  'chat.allow.notAbsolute': 'The studio allows only a folder named by its full path.',
  'chat.allow.missing': 'That folder isn’t there any more.',
  'chat.allow.notFolder': 'That path is a file, not a folder.',
  'chat.allow.root': 'The studio never allows a whole drive or disk.',
  'chat.allow.home': 'The studio never allows your home folder or a folder that holds it.',
  'chat.allow.secrets':
    'The studio never allows a folder of sign-ins or keys, such as .ssh, .aws or secrets.',
  'chat.allow.inside': 'That folder is inside this product, so the agent may read it already.',
  'chat.allow.linked':
    'That folder is a link to another place, so the studio doesn’t allow it. Add the real folder to .claude/settings.local.json yourself.',
  'chat.allow.settings':
    'The product’s .claude/settings.local.json isn’t settings the studio can read, so it was left as it is.',
  'chat.lines.end': 'Done in {time}',
  'chat.lines.failed': 'Stopped after {time}',
  'chat.lines.codexPreparing': 'Waiting for Codex. The Windows sandbox may still be preparing.',
  'chat.lines.codexIdle':
    'Codex was still waiting to start after {time}. The studio asked it to stop.',
  'chat.lines.count': '{count, plural, one {# call refused} other {# calls refused}}',
  'chat.lines.undone': 'Undone after this turn: {paths}{more, plural, =0 {} other { and # more}}',
  'chat.lines.changedOutside':
    'Changed outside this work during the turn: {paths}{more, plural, =0 {} other { and # more}}',
  'chat.lines.checkRefused':
    'Left for a person, since the check could not safely write past it: {paths}{more, plural, =0 {} other { and # more}}',
  'chat.lines.checkUnfinished':
    'The check could not finish, so this turn failed: {paths}{more, plural, =0 {} other { and # more}}',
};
