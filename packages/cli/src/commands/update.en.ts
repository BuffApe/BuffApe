export const en = {
  'update.line':
    "{name} {latest} is out (you're on {current}): {counts}. ape upgrade --check shows what's in it.",
  'update.lineNoHighlights': "{name} {latest} is out (you're on {current}). What's in it: {link}",
  'update.new': '{count, number} new',
  'update.better': '{count, number} better',
  'update.fixed': '{count, number} fixed',
  'update.security': '{count, number} security',
  'update.kind.new': 'New',
  'update.kind.better': 'Better',
  'update.kind.fixed': 'Fixed',
  'update.kind.security': 'Security',
  'update.upToDate': '{name} {current} is the newest release.',
  'update.unreachable':
    "Couldn't reach {registry} to check for a newer release. Nothing was changed.",
  'update.stepsNone': 'Upgrading: nothing to do by hand.',
  'update.steps':
    'Upgrading: your agent has steps to do from {count, plural, one {# release} other {# releases}}: {list}. ape upgrade prints them, oldest first.',
  'update.stepsMany':
    'Before 1.0 a release may break things: each of these releases brings its own steps, so this is more than one step.',
  'update.older': 'Releases older than these, and their steps, are in the full notes: {link}',
  'update.fullNotes': 'Full notes: {link}',
  'update.checkFlag':
    'Show what is new since this product’s release and whether it needs steps; changes nothing',
  'update.toFlag': 'the release, e.g. 0.6.0 or v0.6.0, or latest for the newest',
  'update.needsTo': 'Name a release with --to <version> (or --to latest), or ask with --check.',
  'update.noLatest':
    "Couldn't read the newest release from {registry}. Name one with --to <version>.",
};
