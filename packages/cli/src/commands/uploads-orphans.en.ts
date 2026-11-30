// English words of uploads-orphans.ts: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'uploadsOrphans.help': 'Originals in the bucket that no upload names (see PRIVACY_SECURITY.md)',
  'uploadsOrphans.remove': 'Remove exactly the originals listed, after checking each once more',
  'uploadsOrphans.none': 'No original older than {age} lacks a row.',
  'uploadsOrphans.line': '{id}  {age}  {size}',
  'uploadsOrphans.total':
    '{count, plural, one {# original} other {# originals}} without a row, {size} in all.',
  'uploadsOrphans.wrong':
    'The uploads table has no rows but the bucket holds {count, plural, one {# original} other {# originals}}: this database looks wrong or empty (check DATABASE_URL, or whether a restore was switched to). Nothing was removed.',
  'uploadsOrphans.listOnly':
    'Nothing was removed. Run again with --remove to delete the originals that qualify then (the list is made again).',
  'uploadsOrphans.removing': 'Removing {count, plural, one {# original} other {# originals}}.',
  'uploadsOrphans.removed': 'Removed {count, plural, one {# original} other {# originals}}.',
  'uploadsOrphans.hours': '{n} h',
  'uploadsOrphans.days': '{n} d',
};
