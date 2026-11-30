export const en = {
  'intake.description': 'Intake keys of extensions removed from this release',
  'intake.orphans': 'List removed extensions with intake keys not yet revoked; warn only',
  'intake.json': 'extension names and counts as JSON, or null when the check could not run',
  'intake.revoke': 'Revoke a removed extension’s intake keys in this database',
  'intake.orphan':
    'Warning: {extension} holds {count} intake key(s) not yet revoked; run ape server revoke-intake {extension} <destination>.',
  'intake.revoked': 'Revoked {count} intake key(s) of {extension}.',
  'intake.installed':
    '{extension} is composed in this release: revoke its intake keys from its console section.',
  'intake.unknown': 'No intake keys are known for extension "{extension}" in this database.',
  'intake.unavailable':
    'Warning: intake keys could not be checked. Run ape intake orphans in the running release on the server.',
};
