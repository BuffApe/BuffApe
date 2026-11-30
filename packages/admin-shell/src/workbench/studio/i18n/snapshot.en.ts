export default {
  'studio.loop.snapshot.recorded':
    'Version recorded with this snapshot. It is ready for review; approval is still waiting.',
  'studio.loop.snapshot.status.mismatch':
    'Save the snapshot files before recording. If they are already saved, this proof is stale; take a new snapshot here.',
  'studio.loop.snapshot.journey':
    'Use Save this step, take a snapshot, save its files, then record a version for review.',
  'studio.loop.snapshot.source': 'Saved source',
  'studio.loop.snapshot.empty': 'Nothing recorded yet. Take a snapshot to start.',
  'studio.loop.snapshot.addChange': 'Add a change in Plan first.',
  'studio.loop.snapshot.checkout': 'Checkout',
  'studio.loop.snapshot.commit': 'Saved commit',
  'studio.loop.snapshot.save': 'Save this step',
  'studio.loop.snapshot.take': 'Take snapshot',
  'studio.loop.snapshot.retry': 'Retry snapshot',
  'studio.loop.snapshot.stop': 'Stop snapshot',
  'studio.loop.snapshot.approve': 'Review and approve',
  'studio.loop.snapshot.approval': 'Recording proof does not approve the look.',
  'studio.loop.snapshot.status.unavailable': 'The saved source could not be read. Reload the page.',
  'studio.loop.snapshot.readFailed': 'Git could not read the saved source. Reload the page.',
  'studio.loop.snapshot.checking': 'Checking saved source…',
  'studio.loop.snapshot.silent':
    'The saved source has not been read for {count, plural, one {# minute} other {# minutes}}.',
  'studio.loop.snapshot.status.unsaved':
    'You have unsaved changes. Use Save this step before taking a snapshot.',
  'studio.loop.snapshot.status.linked':
    '{coding, select, yes {{here, select, yes {This studio is open in the checkout where {change} is being built} other {{change} is being built in its own checkout}}. Its approved prototype is on main, so there is nothing to record from that checkout. Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch.} other {{here, select, yes {This studio is open in {change}’s own checkout} other {{change} is checked out in {path}}}. Take snapshot draws it there with its own servers, and Save keeps its snapshot files on the change’s branch. The studio records only on main, so in a terminal in {here, select, yes {this folder} other {that folder}}: commit all its changes and the new prototype/snapshots folder, then run pnpm ape prototype version {change} --why "what changed".}}',
  'studio.loop.snapshot.status.idle': 'Ready to snapshot this saved source.',
  'studio.loop.snapshot.status.serversNeeded':
    'The development servers are needed. Start this checkout’s app, console and API from {page}, then retry here.',
  'studio.loop.snapshot.status.running': 'Taking the snapshot…',
  'studio.loop.snapshot.progress':
    'Taking the snapshot: {done, number} of {total, plural, one {# scene} other {# scenes}}',
  'studio.loop.snapshot.reused': 'reused from {commit}',
  'studio.loop.snapshot.noApi': 'drawn without an API',
  'studio.loop.snapshot.result':
    'Passed: {count, plural, one {# scene} other {# scenes}}, no problems',
  'studio.loop.snapshot.status.stopped':
    'Snapshot stopped. No passing proof was recorded. Retry when you are ready.',
  'studio.loop.snapshot.status.failed':
    'Snapshot failed. Fix the problems, save any source changes, then retry.',
  'studio.loop.snapshot.status.passed':
    'All scenes passed for this saved source. You can record a version.',
  'studio.loop.snapshot.proof': 'Snapshot proof',
  'studio.loop.snapshot.failed': 'Snapshot problems',
  'studio.loop.snapshot.noProblems':
    'Snapshot failed before any problems could be listed; take it again.',
  'studio.loop.snapshot.more': 'and {count, number} more',
  'studio.loop.snapshot.count':
    '{count, plural, one {# problem needs} other {# problems need}} attention.',
  'studio.loop.snapshot.hold':
    'Record version needs a passing snapshot for the displayed saved source and checkout. Recording uses the saved snapshot files.',
} satisfies Record<string, string>;
