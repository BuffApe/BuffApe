export const en = {
  'ui.save.task':
    '{step, select, brief {Save brief} plan {Save plan} journeys {Save journeys} structure {Save structure} brand {Save brand} prototype {Save prototype} build {Save build} release {Save release} level {Save level} prototype_approval {Approve prototype} places_approval {Approve places} other {Save step}}',
  'ui.save.unsaved':
    '{count, plural, one {# file is} other {# files are}} not saved in this change.',
  'ui.save.unreadable': 'The studio could not confirm which files are saved in this change.',
  'ui.save.commitUnknown':
    "Git or a repository check ran, but this save's commit could not be confirmed on HEAD (a hook may have committed on top of it or moved HEAD), so check the commit and index before continuing. In the product's folder run git reset HEAD -- with these paths: {files} (it changes only what Git has staged, never your files), and do not commit from a terminal before that step, since it could undo the save. Then reload the file list and save again if it still lists them. For a prototype approval, run git checkout HEAD -- with that record's path (prototype/versions/<change>.json) instead: if the record then shows the approval, it is saved; otherwise approve again.",

  'ui.save.secret': 'Secret paths cannot be saved: {file}.',
  'ui.save.protected':
    'The studio does not save protected paths: {files}. Untick them; if the change should stay, review it and commit it yourself.',
  'ui.save.protection':
    'Nothing was saved: the studio cannot read agents.protected in the committed buffcore.config.ts. Write it as a plain list of quoted paths, commit that yourself, then save again.',
  'ui.save.link': 'A linked path or a path outside the repository cannot be saved: {file}.',
  'ui.save.exact': 'The staged files differ from the reviewed set. Review the source again.',
  'ui.save.checksChanged':
    'Nothing was committed, because a repository check changed these files after review: {files}. Review them and save again.',
  'ui.save.workingChanged':
    'The repository\u2019s checks left changed working files outside the commit. Review and save those changes before continuing.',
  'ui.save.afterUnknown':
    'A commit exists, but what it contains could not be confirmed against the files you reviewed, so it is not shown as saved. Look at the commit and Git status before continuing.',

  'ui.save.linked': 'Nothing was saved.',
  'ui.save.snapshotAgain':
    'Nothing was saved: the snapshot files in this checkout are no longer the ones its last snapshot took. Take the snapshot again.',
  'ui.save.invalid':
    'Choose Brief, Plan, Brand, Journeys, Structure, Prototype, Build or Release to save.',
  'ui.save.running': 'Wait for the loop chat to finish before saving this step.',
  'ui.save.main': 'Open main before saving this step.',
  'ui.save.empty': 'There is nothing to save for this step.',
  'ui.save.markBuiltUnavailable':
    'This change cannot be marked built. Refresh Work and check its approved prototype.',
  'ui.save.markBuiltShallow': 'Load the full Git history before marking this change built.',
  'ui.save.markBuiltDone': 'Marked built.',
  'ui.save.preview':
    'Choose the files for this save, review the set, then confirm its fingerprint.',
  'ui.save.done': 'Saved: {files}.',
  'ui.save.staged':
    'Still staged (a terminal commit would apply these changes, including any deletions): {files}{count, plural, =0 {} other { and # more}}.',
  'ui.save.index':
    "Commit {commit} exists, but refreshing the index failed. Close any other Git operation; remove .git/index.lock only if it is stale, then, in the product's folder, run git reset HEAD -- with these paths: {files}.",
  'ui.save.indexUnread':
    "Git could not list which staged paths differ from that commit, so others may also have been left: in the product's folder run git status and git reset HEAD -- with any path that shows as staged but was committed.",
  'ui.save.timeout':
    'Git or a product hook ran too long and was stopped. Check git status before saving again.',
  'ui.save.held': 'Git or a product hook refused the save. Nothing was committed.',
  'ui.save.hooksEdited':
    'The Save stopped before running any hook: these files in the hooks folder differ from the last commit: {files}. Commit or discard them, then save again. Nothing was committed.',
  'ui.save.hooksMore': '{count, number} more',
  'ui.save.gitVersion': 'Saving from the studio needs Git 2.36 or later.',
  'ui.save.gitBusy':
    'Git is busy: an agent’s turn changed git’s settings, and the check after it will restore them. Nothing was saved; save again when the turn ends.',
  'ui.save.busy': 'Another save is running. Wait for it to finish.',
  'ui.save.mainMoved':
    'Main changed or was locked while this save ran, so nothing was committed. Reload the file list and save again. If this repeats while no other Git command runs, remove the stale lock file that git rev-parse --git-path refs/heads/main.lock names in the product folder.',
};
