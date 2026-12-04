export default {
  'studio.prototype.intro': 'Try your app first. Then review a version before you approve it.',
  'studio.prototype.draft': 'Current draft',
  'studio.prototype.sample': 'Sample data',
  'studio.prototype.app': '{name} · your app',
  'studio.prototype.open': 'Open app in new tab',
  'studio.prototype.journeys': 'Try a journey',
  'studio.prototype.play': 'Play: {title}',
  'studio.prototype.none': 'No playable journeys yet. You can still try the app yourself.',
  'studio.prototype.status.stopped': 'Your app is not running',
  'studio.prototype.reason.stopped':
    'Open Dev server and choose Start. Then come back to Prototype.',
  'studio.prototype.status.failed': 'The app did not load here',
  'studio.prototype.reason.failed':
    'It may still open in its own tab. Try it there. Taking a snapshot does not need this preview.',
  'studio.prototype.status.missing': 'No prototype app yet',
  'studio.prototype.reason.missing':
    'Ask your design agent to make the app’s prototype home from your journeys.',
  'studio.prototype.status.loading': 'Loading your app…',
  'studio.prototype.reason.loading':
    'Waiting for the app to answer. If it does not answer, we will say so.',
  'studio.prototype.status.blocked': 'The app cannot be shown here',
  'studio.prototype.reason.blocked':
    'This page cannot safely show the app at its current address. Open it in its own tab.',
  'studio.prototype.status.refused': 'The app blocks this preview',
  'studio.prototype.reason.refused':
    'The app is running but blocks this page from showing it. Restart the app from the studio.',
  'studio.prototype.status.cookies': 'The app needs its own tab',
  'studio.prototype.reason.cookies':
    'Your browser may be blocking sign-in inside this page. Try the app in its own tab.',
  'studio.prototype.status.silent': 'The app did not answer',
  'studio.prototype.reason.silent':
    'The app did not answer (it may be from a different release: upgrade @buffcore/app-shell and @buffcore/admin-shell together). It may still open in its own tab.',
  'studio.prototype.status.reply': 'The studio cannot accept the app’s answer',
  'studio.prototype.reason.reply': 'The app answered, but the studio cannot read it.',
  'studio.prototype.cause.too-long':
    'The app’s reply is {length, number} characters; the studio accepts up to {limit, number}.',
  'studio.prototype.cause.origin': 'The app answered from {seen}; the studio expected {expected}.',
  'studio.prototype.cause.opaque':
    'The app answered from a page with no address of its own (a sandboxed page); the studio expected {expected}.',
  'studio.prototype.cause.hello':
    'The app’s hello is not in the form this studio expects (it may be from a different release: upgrade @buffcore/app-shell and @buffcore/admin-shell together).',
  'studio.prototype.cause.navigation':
    'The app answered for another page load than this one. Reload the page.',
  'studio.prototype.cause.port':
    'The app’s hello did not bring exactly one reply port, so the studio cannot talk to it.',
  'studio.prototype.cause.malformed':
    'The app’s reply is not in the shape this studio expects (it may be from a different release: upgrade @buffcore/app-shell and @buffcore/admin-shell together).',
  'studio.prototype.left.limit':
    'The app listed {count, number} journeys; the studio shows up to {limit, number}.',
  'studio.prototype.left.key':
    'A journey has a key the studio cannot use (letters, digits, - and _, up to 80 characters), so it is left out.',
  'studio.prototype.left.duplicate':
    'Journey ‘{key}’ repeats another journey’s key, so it is left out.',
  'studio.prototype.left.title':
    'Journey ‘{key}’ has no title (or one over 240 characters), so it is left out.',
  'studio.prototype.left.steps':
    'Journey ‘{key}’ has no steps (or more than 1,000), so it is left out.',
  'studio.prototype.left.shape':
    'Journey ‘{key}’ is not in a shape the studio reads, so it is left out.',
  'studio.prototype.dev': 'Open Dev server',
  'studio.prototype.ask': 'Ask the design agent',
  'studio.prototype.prepared': 'Request prepared. Copy it to your design agent when you are ready.',
  'studio.prototype.request':
    'Make the prototype home for {name} from the journeys, so I can try the app.',
  'studio.prototype.review': 'Versions and approval',
  'studio.prototype.working':
    'The app above is the current draft. Approval below is for the selected saved version.',
  'studio.prototype.why.record': 'Take a passing snapshot and save its files first.',
  'studio.prototype.why.approve': 'Record a version before approving it.',
  'studio.prototype.why.older':
    'This is an older version, kept as history. The newest version is {latest}; the approved version is {approved}.',
  'studio.prototype.closed':
    'The signing window for {version} has closed; {approved} stays approved.',
  'studio.prototype.waiting':
    '{version} waits for {count, plural, one {# more signature} other {# more signatures}}; {approved} stays approved.',
  'studio.prototype.why.compare': 'Save two versions to compare them.',
  'studio.prototype.why.snapshot': 'The prototype app must be available before taking a snapshot.',
  'studio.prototype.why.right':
    'Approval was not recorded. You do not have permission to approve this prototype.',
  'studio.prototype.scenes': 'Scenes',
  'studio.prototype.sceneHelp': 'Review the saved screens before approving a version.',
  'studio.prototype.browse': 'Browse scenes',
  'studio.prototype.signInHelp': 'Trouble signing in?',
  'studio.loop.proto.aiApproval': 'Approved by AI',
  'studio.loop.proto.rec.ai': 'AI ({model}): {reason}',
  'studio.loop.proto.reopen': 'Reopen',
  'studio.loop.proto.reopenHelp':
    'A person reopens an AI approval; the version then waits for a person.',
} satisfies Record<string, string>;
