export const en = {
  'ui.snapshot.progress.done': 'Snapshot: {done} scenes completed.',
  'ui.snapshot.progress.total': 'Snapshot: {done}/{total} scenes completed.',
  'ui.snapshot.failed.evidence':
    'Snapshot proof could not be saved; release is closed. Take Snapshot again.',
  'ui.snapshot.failed.evidence.open':
    'Earlier passing Snapshot proof could not be removed; release is still open. Check the saved proof before continuing.',
  'ui.checks.command': 'Check',
  'ui.checks.failed': 'Checks failed; fix the listed problems and run them again.',
  'ui.snapshot.more': 'and {count, number} more',
  'ui.snapshot.lock.failed': 'The action could not finish; check its lock and try again.',
  'ui.snapshot.finding.hidden': 'This finding has details that are not shown here.',
  'ui.snapshot.failed.problems': 'Snapshot failed; fix the listed problems and take it again.',
  'ui.snapshot.failed.empty': 'Snapshot failed before any problems could be listed; take it again.',
  'ui.snapshot.failed.keptScene': 'Scene "{scene}" has a problem in {path}.',
  'ui.snapshot.failed.timeout': 'Snapshot reached its time limit; take it again.',
  'ui.snapshot.failed.output': 'Snapshot reached its output limit; take it again.',
  'ui.snapshot.failed.servers': 'Start the development servers, then take the snapshot again.',
  'ui.compare.failed': 'The comparison reached its time limit. Try comparing again.',
  'ui.compare.output':
    'Comparison output was cut at its limit. Run the same pnpm ape prototype compare command in a terminal.',
  'ui.compare.notVersion':
    'A version is a number such as 4 or v4; list the recorded versions with pnpm ape prototype versions.',
  'ui.compare.unknownChange': 'That is not a change id; use one from plan/changes, such as C-012.',
  'ui.compare.noVersion':
    'This change has no such recorded version; list its versions with pnpm ape prototype versions.',
  'ui.compare.noFromSnapshot':
    'Snapshot for {version, select, unknown {the first version you named} other {v{version}}} is missing, unfinished, changed, or unreadable. Compare other recorded versions or take a new snapshot and record a new version.',
  'ui.compare.noToSnapshot':
    'Snapshot for {version, select, unknown {the second version you named} other {v{version}}} is missing, unfinished, changed, or unreadable. Compare other recorded versions or take a new snapshot and record a new version.',
  'ui.compare.noCheckoutSnapshot':
    'The comparison could not select a usable snapshot from the checked-out commit. If a report in prototype/snapshots/ is malformed, repair or remove it and commit the change before retrying. If the checkout is missing a finished snapshot, run pnpm ape prototype snapshot for all scenes and commit it.',
  'ui.compare.noGit':
    'Git could not read the repository history. Check the checkout and make sure the commits for the comparison are available.',
  'ui.compare.unexpected':
    'The comparison failed unexpectedly. Run pnpm ape prototype versions --json. If that fails, check the change’s file in prototype/versions/. If the versions look right, report the comparison failure.',
  'ui.snapshot.noChange': 'There is no change selected for a snapshot.',
  'ui.shot.invalid': 'The studio asked for a picture it cannot take.',
  'ui.shot.notRunning': 'The app is not running, so its marked screen cannot be shot.',
  'ui.shot.failed': 'The marked screen could not be shot: {reason}',
  'ui.snapshot.readFailed': 'Git could not read the saved source.',
  'ui.snapshot.proof':
    'Record version needs unchanged passing snapshot proof for this change, saved source and checkout. Save the review files and take a new snapshot if needed.',
  'ui.snapshot.linked':
    '{coding, select, yes {{here, select, yes {This studio is open in the checkout where {change} is being built} other {{change} is being built in its own checkout}}. Its approved prototype is on main, so there is nothing to record from that checkout. Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch.} other {{here, select, yes {This studio is open in {change}’s own checkout} other {{change} is checked out in {path}}}. Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch. The studio records only on main, so in a terminal in {here, select, yes {this folder} other {that folder}}: commit all its changes and the new prototype/snapshots folder, then run pnpm ape prototype version {change} --why "what changed".}}',
  'ui.snapshot.timeout':
    'Snapshot exceeded its {minutes, number} minute time limit and was terminated. No passing proof was recorded.',
  'ui.snapshot.exit': 'Snapshot child exited with code {code, number}.',
  'ui.snapshot.log.exit':
    'Snapshot stopped with exit code {code, number} before any problems could be listed. Its whole output is in this file.',
  'ui.snapshot.log.timeout':
    'Snapshot stopped at its {minutes, number}-minute time limit. What it printed is in this file.',
  'ui.snapshot.log.signal':
    'Snapshot was stopped by the signal {signal} before any problems could be listed. Its whole output is in this file.',
  'ui.snapshot.log.timeoutAny':
    'Snapshot stopped at its time limit. What it printed is in this file.',
  'ui.snapshot.log.output':
    'Snapshot stopped at its output limit. What it printed is in this file.',
  'ui.snapshot.log.noReport':
    'Snapshot ended without writing its result. Its whole output is in this file.',
  'ui.snapshot.signal': 'Snapshot child stopped with signal {signal}.',
  'ui.snapshot.stopped': 'Snapshot stopped by request. No passing proof was recorded.',
  'ui.snapshot.shutdown':
    'Snapshot stopped because the studio shut down. No passing proof was recorded.',
  'ui.snapshot.sourceChanged': 'The saved source changed during the snapshot. Take a new snapshot.',
  'ui.snapshot.failure': 'Snapshot {change} failed: {reason}',
  'ui.snapshot.output':
    'Snapshot exceeded its output limit and was terminated. No passing proof was recorded.',
  'ui.prototype.reason': 'Recorded from the studio after saving the source.',
  'ui.run.unknown': 'Nothing to run for {id}.',
  'ui.run.running': '{id} is running already.',
};
