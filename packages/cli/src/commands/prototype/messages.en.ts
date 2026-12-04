// The CLI's prototype commands in English: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'prototype.moduleFailed': 'Module failed to load.',
  'prototype.moduleHttpError': 'Module request failed with HTTP {status}.',
  'prototype.loadFailure': '{scene}: {file}. First error: {error}',
  'prototype.importChain': 'Imports: {imports}',
  'prototype.smallTarget':
    '{element} "{label}": {width} x {height}. Draw the small visual inside a {target} px hit area, for example a {icon} px icon inside a {target} px button.',
  'prototype.sceneHelp': 'snapshot matching scenes; repeat or separate patterns with commas',
  'prototype.sceneTimeoutHelp':
    'per-scene render limit in seconds (default 30; a timeout gets twice the limit on retry)',
  'prototype.sceneTimeout': 'Rendering did not finish within {seconds} seconds.',
  'prototype.timeoutRetried': 'Retried once at twice the render limit: {scenes}.',
  'prototype.renderRetried': 'Retried once after a render error: {scene}. First error: {error}',
  'prototype.selectedPassed': 'Every check passed for the selected scenes.',
  'prototype.fullPassed':
    'Every check passed. Save report.json, data.json and design.json in Git with your change for review. The screenshots stay on this computer.',
  'prototype.partialNoFailure':
    'This report is partial because there is no earlier full report with failed scenes for this commit.',
  'prototype.partialCommit':
    'This report is partial because the earlier report is from a different commit.',
  'prototype.partialDirty':
    'This report is partial because the earlier report and this run differ on unsaved work.',
  'prototype.partialDesign':
    'This report is partial because the design changed since the earlier run.',
  'prototype.partialInputs':
    'This report is partial because the snapshot inputs changed or could not be verified.',
  'prototype.partialCoverage':
    'This report is partial because the selection does not cover all failures or the earlier run is missing other scenes.',
  'prototype.partialEvidence':
    'This report is partial because the earlier run’s remaining scenes or screenshots could not be verified.',
  'prototype.reportChanged':
    'The previous snapshot report changed during this run. Take the selected snapshot again.',
  'prototype.invalidSceneTimeout':
    '--scene-timeout must be a positive number of seconds, at most 2147483.647.',
  'prototype.unknownScene': 'No scene matches pattern "{pattern}".',
  'prototype.checkoutChanged':
    'The checkout changed during the run (it was at {before}, now {after}); start the snapshot again.',
  'prototype.renderFailed': 'Scene rendering failed.',
  'prototype.devOverlay': 'A development error overlay was showing.',
  'prototype.fontMismatch':
    'Hint to review: scene "{scene}" renders "{text}" in "{rendered}" instead of "{expected}".',
  'prototype.mediaLate':
    'Hint to review: scene "{scene}" was still loading a font or picture after {seconds} seconds; its pictures show it as it was.',
  'prototype.identicalMore': '{scenes}, and {count} more',
  'prototype.identical':
    'These scenes look exactly alike: {scenes}. Make them differ, or remove one.',
  'prototype.sceneStart': '  Snapshotting scene "{scene}"…',
  'prototype.continuing':
    'Continuing from scene {next} of {total}: {count, plural, one {# scene was already finished} other {# scenes were already finished}}.',
  'prototype.failedSnapshot':
    'A failed or unreadable snapshot report cannot record a version. Fix the failures and take another snapshot.',
  'prototype.folderHeld':
    'A program still has the folder {folder} open, such as a dev server’s file watcher; the snapshot went on without removing it.',
  'prototype.folderExists':
    'The snapshot could not be published: the folder {folder} already exists and could not be replaced. Take the snapshot again.',
  'prototype.folderHeldPublish':
    'The snapshot could not be published: a program still has the folder {folder} open, such as a dev server’s file watcher. Stop that program or exclude prototype/snapshots from its watcher, then take the snapshot again.',
  'prototype.unfinishedSnapshot':
    'The last snapshot of this commit did not finish: take it again (every scene), then record.',
  'prototype.warming': '  Warming {surface}…',
  'prototype.warmFailed':
    '  {surface} didn’t draw while warming; each scene retries a page that didn’t load.',
  'prototype.relaunching': '  Relaunching Chromium after {count} scenes…',
  'prototype.retried': ' (retried once)',
  'prototype.remade': 'remade',
  'prototype.problems': '{count} problem(s)',
  'prototype.sceneResult': '  {title}: {result}{retry}',
  'prototype.drawFallbacks':
    'Full-page fallbacks in the scenes drawn this run: {looks} looks, {scenes} scenes.',
  'prototype.sceneFailed': 'Scene "{scene}" failed{retry}: {detail}',
  'prototype.serverUnavailable':
    'Server "{server}" is not answering for scene "{scene}". {status}.',
  'prototype.serverExitCode': 'Last exit code was {code}',
  'prototype.serverSignal': 'Last exit was from signal {signal}',
  'prototype.serverStatusUnknown': 'Exit status is unknown',
  'prototype.serverUnknown': 'unknown',
  'prototype.serverRetried': ' (retried after the server came back)',
  'prototype.partialSnapshot':
    'A partial snapshot cannot record a version. Snapshot every scene first.',
  'prototype.staleSnapshot':
    'The snapshot is stale or no longer matches what was saved. Snapshot every scene again.',
  'prototype.staleInputs':
    "The snapshot is stale: a file other than the version's records changed since it was taken: {files}{more, select, yes { (and {count, number} more)} other {}}. Take the snapshot again.",
  'prototype.dirtySnapshot':
    'This snapshot was taken over unsaved work (or by an older ape that did not say). Save the work and take the snapshot again.',
  'prototype.lookMismatch':
    "This snapshot's design or sample data is not what the saved commit gives. Save the work and take the snapshot again. Sample data must give the same values every time it is read: no dates from the clock, no random values.",
  'prototype.lookUnread':
    'Record could not read the design or sample data of the saved commit: it failed, took too long or is too large to copy. Run ape prototype snapshot to see why.',
  'prototype.unknownCommit': 'There is no commit "{commit}" in this repository.',
  'prototype.noRecordedSnapshot':
    'Commit {commit} holds no snapshot with the recorded report and data model.',
  'prototype.snapshotMismatch': 'The recorded snapshot data or design fingerprint does not match.',
  'prototype.person':
    "approving is a person's: run this in your own terminal, or approve in the workbench",
  'prototype.unknown': 'Unknown change {change}: add it to plan/changes/ first.',
  'prototype.dirty':
    'Commit first: a prototype version needs an unchanged checkout. Save these files or set them aside, then record again: {files}.',
  'prototype.why': 'Give one line on what changed and why: --why "<line>".',
  'prototype.approved': '{change} already approved at v{version}.',
  'prototype.olderVersion':
    '{change} is approved at v{version}. Only the newest saved version, v{latest}, can replace it.',
  'prototype.personReplaces':
    '{change} is approved at v{version}. Only a person can replace that approval.',
  'prototype.newerWaits': 'A newer version (v{version}) is recorded and waits for approval.',
  'prototype.newerSigned':
    'A newer version (v{version}) is recorded and waits for approval: {signed} of {needed} signed.',
  'prototype.missing': '{change} has no version {version}.',
  'prototype.noApproval': '{change} has no approved prototype version.',
  'prototype.checkChange': '--check needs --change <id> to read its approved version.',
  'prototype.confirm': 'Type {change} to approve v{version}: ',
  'prototype.cancelled': 'Approval cancelled: the change id did not match.',
  'prototype.identity': 'Set git config user.email before approving.',
  'prototype.duplicateChange': '{change} is named twice; nothing was recorded.',
  'prototype.unreadableRecord':
    'prototype/versions/{change}.json cannot be read; nothing was recorded.',
  'prototype.changeRefused': '{change}: {reason}',
  'prototype.record': 'The version record does not match {change}.',
  'prototype.milestoneInvalid': 'Milestone {milestone} is unavailable: {reason}',
  'prototype.milestoneKey': 'use a milestone key such as M-001 (three digits).',
  'prototype.milestoneDuplicate': 'a milestone key or change id is used more than once.',
  'prototype.milestoneRoadmap': 'its unique heading is missing from plan/roadmap.md.',
  'prototype.milestoneChanges': 'a change file is invalid.',
  'prototype.milestoneMembership': 'roadmap membership and change headers do not agree.',
  'prototype.milestoneSource':
    'its source commit must exist, have a full hash and be an ancestor of HEAD, with a readable plan.',
  'prototype.milestoneMissing': 'its milestone version record is missing.',
  'prototype.milestoneRecord': 'its milestone version record is invalid.',
  'prototype.milestoneCovers': 'the covered changes do not match the source commit in order.',
  'prototype.milestoneApproval': 'an approval does not match its version source and fingerprints.',
  'prototype.milestoneNext': "{change} needs the milestone's next version ({milestone}).",
  'prototype.milestonePending': 'milestone versions arrive with AP1.2',
  'prototype.scopeChanged':
    'The approval scope changed. Review the current milestone version and try again.',
  'prototype.fullSnapshot': 'A full passing snapshot of this source is required.',
  'prototype.selectMilestone':
    'Select milestone {milestone} to record or approve its covered changes.',
  'prototype.noCovers':
    'This milestone has no covered changes; add a change before recording or approving.',
  'prototype.chooseMilestone':
    'Choose one milestone for this run; no milestone was recorded or approved.',
  'prototype.signaturesNeeded': 'The milestone version still needs the required signatures.',
  'prototype.inputsUnavailable':
    "The prototype's source inputs are unavailable; record a supported full snapshot.",
  'prototype.inputsLarge':
    'The prototype reaches more files than the approval check can read (the limit is {limit}), so an edit after an approval cannot be judged. Record the version again and approve it again.',
  'prototype.moreFiles': '{count, number} more',
  'prototype.inputsResolver':
    "The approval can't follow the prototype's source inputs, so they are unavailable.{disk, select, none {} other { These files read the disk when they run: {disk}.}}{outside, select, none {} other { These name a path outside the repository: {outside}.}}{unread, select, none {} other { The scan can't read these files or what they name: {unread}.}}",
  'prototype.historyOnly':
    "This change's approval was for its milestone. Start a new change to approve it on its own.",
  'prototype.mergeRuleUnmet':
    "The milestone version doesn't have the signatures the merge rule asks for.",
  'prototype.versionHelp':
    'Record the full snapshot source as the next prototype version of each change named',
  'prototype.approveHelp': 'Approve one version in your own terminal (a person only)',
  'prototype.versionsHelp': 'List prototype versions, marking the approved one',
  'prototype.compareHelp': 'Compare data, design and scenes between versions (or the checkout)',
  'prototype.whyHelp': 'one line on what changed and why',
  'prototype.numberHelp': 'the version number (default latest)',
  'prototype.jsonHelp': 'as JSON; exit 0 ok, 1 refused, 2 could not run',
  'prototype.changeHelp': "compare with this change's approved prototype version",
  'prototype.checkHelp': 'exit 1 on unexplained differences from the approved model',
  'prototype.recorded': 'Recorded {change} v{version}.',
  'prototype.savedApproval': 'Approved {change} v{version}.',
  'prototype.row': '{change} v{version}{approved}: {commit} — {why}',
  'prototype.mark': ' (approved)',
  'prototype.design': 'Design changed: {changed} ({before} → {after})',
  'prototype.compareSame': 'Nothing changed between v{from} and v{to}.',
  'prototype.compareSameCheckout': 'Nothing changed between v{from} and the checkout.',
  'prototype.scenes': 'Scenes added: {added}; removed: {removed}',
  'prototype.help': "The prototype: snapshots, versions, approval, data and a commit's export",
  'prototype.dataHelp':
    'The records and fields the sample data implies, compared with an approved prototype version',
  'prototype.snapshotFiles':
    'report.json and data.json: run ape prototype snapshot and commit them',
  'prototype.mcpVersion':
    '`ape prototype version <change> --why <line> --json`: record the full snapshot source commit as the next version.',
  'prototype.mcpVersions':
    '`ape prototype versions [change] --json`: the repository versions and the one approved version per change.',
  'prototype.mcpCompare':
    '`ape prototype compare <change> <a> [b] --json`: data, design hash and scene changes between versions, or against the checked-out commit.',
  'prototype.mcpData':
    "`ape prototype data [--change <id>] --json`: the sample data model compared with a change's approved prototype version.",
  'prototype.changeInput': 'A change id, e.g. C-012',
  'prototype.dataInput': 'The change whose approved data model to compare with',
  'prototype.summary': '{count} record type(s) in prototype/data/:',
  'prototype.recordRows': '{name} ({file}, {count} sample rows)',
  'prototype.required': 'required',
  'prototype.optional': 'optional',
  'prototype.example': 'e.g. {value}',
  'prototype.relationships': 'Relationships:',
  'prototype.against': 'commit {commit} (its snapshot {snapshot})',
  'prototype.changes': 'Changes against {against}:',
  'prototype.noChanges': 'No changes against {against}.',
  'prototype.dataOwn': "This change's own commits changed these sample files:",
  'prototype.dataMain': 'from main: {count, plural, one {# file} other {# files}} ({files})',
  'prototype.dataUnknown': 'Prototype data status is unknown for {change}. {detail}',
  'prototype.dataHistory': "Could not verify the change's branch and its shared history with main.",
  'prototype.dataAccess':
    'Access to Git history or sample data was denied. From this change’s worktree, run `pnpm ape prototype data --check --change {change}` in your own terminal.',
  'prototype.browserAccess':
    'Access to start Playwright’s Chromium was denied. Run `pnpm ape prototype snapshot` in your own terminal.',
  'prototype.portAccess':
    'Access to open a localhost port for the snapshot was denied. Run `pnpm ape prototype snapshot` in your own terminal.',
  'prototype.snapshotGitAccess':
    'Access to the worktree’s Git metadata was denied. Run `pnpm ape prototype snapshot` in your own terminal.',
  'prototype.snapshotLockAccess':
    'Access to the snapshot lock in the repository’s Git metadata was denied. Run `pnpm ape prototype snapshot` in your own terminal.',
  'prototype.snapshotDataAccess':
    'Access to read sample data in prototype/data was denied. Run `pnpm ape prototype snapshot` in your own terminal.',
  'prototype.dataUncommitted': 'The sample data has uncommitted edits.',
  'prototype.linkedRemake':
    'Screenshots are not made again by hand in a linked worktree. Take a full snapshot: it reuses the scenes that did not change.',
  'prototype.noFreePort':
    'No free port is available for the snapshot servers. Close some programs and take the snapshot again.',
  'prototype.noInstall':
    'This worktree has no installed packages. Install them from the pnpm store, then take the snapshot again.',
  'prototype.installChanged':
    'Packages were installed while the snapshot ran, so its screenshots may not match. Take the snapshot again.',
  'prototype.portNotOurs':
    'Another program is listening where the {server} server runs, so the screenshots could not be trusted. Take the snapshot again.',
  'prototype.portLookupFailed':
    'The snapshot could not look up who listens where the {server} server runs, so its screenshots could not be trusted. Take the snapshot again.',
  'prototype.gitFailed':
    'Git could not say whether this is a linked worktree, so the snapshot was not started. Check that Git works here, then take the snapshot again.',
  'prototype.serverNotReady': 'The {server} server did not answer within {minutes} minutes.',
  'prototype.noSurfaceFolder': 'This product has no {server} folder with a package.json to start.',
  'prototype.worktreeBusy':
    'Another snapshot of this change is already running. Take this one when it has finished.',
  'prototype.noSlot':
    'Two snapshots are already running in this repository. Take this one when one has finished.',
  'prototype.ownFirstHelp':
    "draw the scenes this branch changed before the others (the report's order stays)",
  'prototype.belowFloor':
    'This snapshot has a scene drawn in fewer looks than its matrix needs (the floor: the product’s theme, light and dark, its languages and en-XA), or a floor scene in a full report. Take the snapshot again with ape prototype snapshot (with --full for a full report).',
  'prototype.selectorSkipped':
    'No looks were added beyond the floor: {why}. This snapshot draws the floor alone.',
  'prototype.selectorAdded':
    'The selector added {count, plural, one {# pick} other {# picks}} beyond the floor; report.json lists them in selector.',
  'prototype.selector.agent-unsupported':
    'the selector runs only with Claude Code or Codex ({agent} is set in plan/agents.md and has no read-only turn)',
  'prototype.selector.codex-sandbox':
    'Codex’s elevated Windows sandbox is not set up (set it up once in Codex, then try again)',
  'prototype.selector.ci': 'this is a CI or test run',
  'prototype.selector.host': 'the host starts every agent turn, so this run cannot',
  'prototype.selector.launch': 'the agent could not be started',
  'prototype.selector.failed': 'the agent turn failed',
  'prototype.selector.timeout': 'the agent turn took longer than {seconds} seconds',
  'prototype.selector.secret': 'the agent’s answer quoted a value from {file}, so it was dropped',
  'prototype.selector.shape': 'the agent answered out of shape',
  'prototype.fullHelp':
    'draw every theme, mode and pseudo-locale (the full matrix), not only the floor',
  'prototype.pagesHelp':
    'scene pages open at once, 1 to 4 (default uses cores and free memory, up to 2 with admin scenes)',
  'prototype.invalidPages': '--pages must be a whole number from 1 to {max}.',
  'prototype.lowMemory':
    'This computer has {free} MB of free memory and a snapshot needs at least {need} MB. Close some programs and take the snapshot again, or set APE_SNAPSHOT_MIN_FREE_MB to change this.',
  'prototype.noRender':
    "No scene was drawn: the theme checks failed. Fix the theme, then snapshot again to see each scene's findings.",
  'prototype.drift': 'This change has sample data edits beyond its approved version.',
  'prototype.baseHelp':
    'the path its root is served from (default /), e.g. /s/abc/, or ./ for paths relative to the page',
  'prototype.baseInvalid':
    '--base "{base}" is not a plain path. Use ./ or a path like /s/abc/: letters, digits, - _ ~ and dots, no .. and no address.',
  'prototype.exportServe':
    'Serve that folder at the root of any static file server (e.g. python -m http.server) and open it: no API, database or development server.',
  'prototype.exportServeBase':
    'Serve that folder at {base} of any static file server and open it there: no API, database or development server.',
  'prototype.exportServeRelative':
    'Serve that folder under any path of any static file server and open it there: no API, database or development server.',
  'prototype.milestoneFull':
    'A milestone needs every scene drawn in the full matrix: take a full report of this commit (ape prototype snapshot --full, which reuses what it can) and record it.',
};
