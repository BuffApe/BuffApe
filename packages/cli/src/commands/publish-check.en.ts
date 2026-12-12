export const en = {
  'publish.description': 'Published content: the check a deploy runs on it',
  'publish.check':
    'Check every published and draft record against this release’s blocks and fields; reads only',
  'publish.json': 'the result as one line of JSON',
  'publish.none': 'This product has no published content: nothing to check.',
  'publish.passed':
    'Checked {checked} record version(s) against release {release}: every one fits ({upgraded} will be upgraded as they are read and saved).',
  'publish.acceptNewer':
    'accept records saved by a newer release (to go back): their newer blocks show as nothing until it returns',
  'publish.accepted':
    'Accepted: {count} record version(s) saved by a newer release than {release}. Their newer blocks show as nothing and can’t be edited until that release returns; nothing is lost.',
  'publish.newer':
    'Refused: {count} record version(s) were saved by a newer release of this product than {release}:',
  'publish.newerFix':
    'To go back anyway, deploy with --accept-newer-content: their newer blocks show as nothing and can’t be edited until the newer release returns; nothing is lost.',
  'publish.refused': 'Refused: release {release} can’t upgrade {count} record version(s):',
  'publish.failure':
    '  {kind} {locale} {path} ({state}, item {itemId}, version {versionId}): {problems}',
  'publish.more': '  …and {count} more.',
  'publish.fix':
    'Fix the block’s upgrade (or the records named) and run the check again; nothing was changed, and the release that runs keeps serving.',
};
