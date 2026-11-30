export const en = {
  'compatible.liveValue':
    "{where}, field {field}, needs a live value, which the check can't read safely.",
  'compatible.live.contribution': "{package}'s contribution to {registry}",
  'compatible.live.entry': "{package}'s contribution to {registry}, entry {entry}",
  'compatible.live.path': "{package}'s {path}",
  'compatible.extraction.failed':
    'Candidate extraction failed: expected one valid manifest message and a normal exit.',
  'compatible.extraction.timeout': 'Candidate extraction timed out after {seconds} seconds.',
  'compatible.intake': 'Intake: {key} ({method} {path})',
  'compatible.command':
    'Check whether a package is BuffCore compatible (default: composed packages)',
  'compatible.json':
    'Print JSON with completeness; exit 0 no problems, 1 problems, 2 could not run',
  'compatible.contract': 'Kernel contract',
  'compatible.doors': 'AI doors',
  'compatible.boundaries': 'Package boundaries',
  'compatible.data': 'Sensitive data declarations',
  'compatible.strings': 'Strings through catalogs',
  'compatible.tests': 'Tests and test script',
  'compatible.testMissing': 'Provide test files and a nonempty test script; CI runs the tests.',
  'compatible.manifest': 'Export a BuffCore manifest with a key and description.',
  'compatible.missingKey': 'missing en {key}',
  'compatible.notYet': 'not yet',
  'compatible.pass': 'passed',
  'compatible.fail': 'failed',
  'compatible.refused': 'Package is not BuffCore compatible: {problems}',
  'compatible.review': 'Check each package before signing the catalog',
  'compatible.empty': 'No composed packages could be located.',
  'compatible.skipped': '{key}: skipped (dependency package)',
  'compatible.unavailable': 'Could not check {package}: {tool} failed. Nothing was installed.',
  'compatible.exact': 'Name one exact package version to check: {spec}.',
};
