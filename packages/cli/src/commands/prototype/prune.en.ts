export const en = {
  'prune.help':
    'Remove committed snapshot folders no version names (keeps the newest, HEAD’s and unsaved ones); their history stays in git',
  'prune.dryRunHelp': 'list what would be removed, and remove nothing',
  'prune.jsonHelp': 'the result as JSON; exit 0 done, 2 could not run',
  'prune.unreadable': 'Could not read {file}: fix it, then prune again.',
  'prune.nothing':
    'Nothing to remove: every committed snapshot folder is named by a version, the newest, HEAD’s or unsaved.',
  'prune.wouldRemove':
    '{count, plural, one {Would remove # snapshot folder} other {Would remove # snapshot folders}} no version names: {folders}. Run without --dry-run to remove them.',
  'prune.removed':
    '{count, plural, one {Removed # snapshot folder} other {Removed # snapshot folders}} no version names: {folders}. Commit the deletion: their history stays in git.',
};
