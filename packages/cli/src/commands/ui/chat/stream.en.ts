export const en = {
  'chat.lines.read': 'Read {target}',
  'chat.lines.edit': 'Edited {target}',
  'chat.lines.write': 'Wrote {target}',
  'chat.lines.search': 'Searched for {target}',
  'chat.lines.ran': 'Ran {target}',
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
    'Needs your OK outside the studio: {path}. Add the folder to permissions.additionalDirectories in .claude/settings.local.json yourself. The studio grants nothing.',
  'chat.lines.end': 'Done in {time}',
  'chat.lines.failed': 'Stopped after {time}',
  'chat.lines.codexPreparing': 'Waiting for Codex. The Windows sandbox may still be preparing.',
  'chat.lines.codexIdle':
    'Codex was still waiting to start after {time}. The studio asked it to stop.',
  'chat.lines.count': '{count, plural, one {# call refused} other {# calls refused}}',
};
